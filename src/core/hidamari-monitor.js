import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import { getSampleBounds, rgbLuminance } from './color-analyzer.js';

const APP_ID = 'io.github.jeffshee.Hidamari';
const SIZE = 32;
const HAS_DAMAGE_SIGNAL = GObject.signal_lookup('damaged', Meta.WindowActor.$gtype) !== 0;

function due(player) {
    return !player.damageId && player.actor.mapped &&
        GLib.get_monotonic_time() >= player.nextRead;
}

function isHidamari(actor) {
    const window = actor.get_meta_window();
    return window.get_gtk_application_id() === `${APP_ID}.player` ||
        window.get_sandboxed_app_id?.() === APP_ID ||
        window.get_wm_class()?.toLowerCase() === 'hidamari';
}

class VideoSample {
    constructor(context) {
        this._texture = Cogl.Texture2D.new_with_size(context, SIZE, SIZE);
        this._buffer = Cogl.Offscreen.new_with_texture(this._texture);
        this._buffer.allocate();
        this._buffer.orthographic(0, 0, SIZE, SIZE, -1, 1);
        this._pipeline = Cogl.Pipeline.new(context);
    }

    async read(actor, texture, bounds) {
        const { left, top, right, bottom } = bounds;
        const pipeline = this._pipeline;
        pipeline.set_layer_texture(0, texture);
        try {
            pipeline.set_layer_filters(0, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
            this._buffer.draw_textured_rectangle(pipeline, 0, 0, SIZE, SIZE,
                (left - actor.x) / actor.width, (top - actor.y) / actor.height,
                (right - actor.x) / actor.width, (bottom - actor.y) / actor.height);
        } finally {
            // Never retain a player's full-size texture between samples.
            pipeline.remove_layer(0);
        }

        // Only the downscaled texture is read back. No stage or window screenshots.
        const stream = Gio.MemoryOutputStream.new_resizable();
        try {
            const image = await Shell.Screenshot.composite_to_stream(
                this._texture, 0, 0, SIZE, SIZE, 1, null, 0, 0, 1, stream
            );
            const pixels = image.get_pixels();
            const channels = image.n_channels;
            const stride = image.rowstride;
            let r = 0;
            let g = 0;
            let b = 0;
            for (let y = 0; y < SIZE; y++) {
                let offset = y * stride;
                for (let x = 0; x < SIZE; x++, offset += channels) {
                    r += pixels[offset];
                    g += pixels[offset + 1];
                    b += pixels[offset + 2];
                }
            }
            const count = SIZE * SIZE;
            return rgbLuminance(r / count, g / count, b / count);
        } finally {
            stream.close(null);
        }
    }
}

export class HidamariMonitor {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._players = [];
    }

    sync(desktops) {
        const actors = desktops.filter(isHidamari).reverse();
        if (actors.length === this._players.length &&
            actors.every((actor, i) => actor === this._players[i].actor))
            return;

        this.destroy();
        this._players = actors.map(actor => {
            const player = { actor, nextRead: 0, unchanged: 0 };
            player.destroyId = actor.connect('destroy', () => {
                this._players = this._players.filter(p => p !== player);
                this._onChanged();
            });
            return player;
        });
        this._onChanged();
    }

    get needsUpdate() {
        return this._players.some(due);
    }

    find(clock, monitor, padding, videoOnly) {
        const rect = getSampleBounds(clock, monitor, padding);
        if (!rect)
            return null;

        const bounds = {
            left: monitor.x + rect.left,
            right: monitor.x + rect.right,
            top: monitor.y + rect.top,
            bottom: monitor.y + rect.bottom,
        };
        const player = this._players.find(({ actor }) =>
            actor.mapped && actor.opacity > 0 &&
            actor.x <= bounds.left && actor.x + actor.width >= bounds.right &&
            actor.y <= bounds.top && actor.y + actor.height >= bounds.bottom);
        if (!player || (videoOnly && !due(player)))
            return null;
        return { player, bounds };
    }

    async sample({ player, bounds }) {
        const { actor } = player;
        try {
            const source = actor.get_texture()?.get_texture();
            if (!source || (source.get_n_planes && source.get_n_planes() !== 1))
                return null;

            const texture = source.get_plane ? source.get_plane(0) : source;
            player.sample ??= new VideoSample(texture.get_context());

            // Listen only until the next frame, never on every video frame.
            if (HAS_DAMAGE_SIGNAL && !player.damageId) {
                player.damageId = actor.connect('damaged', () => {
                    actor.disconnect(player.damageId);
                    player.damageId = null;
                });
            }
            const luminance = await player.sample.read(actor, texture, bounds);
            // VLC can keep presenting the same frame even while paused.
            player.unchanged = player.last === luminance ? player.unchanged + 1 : 0;
            player.last = luminance;
            const delay = player.unchanged >= 3 ? 1500 : 500;
            player.nextRead = GLib.get_monotonic_time() + delay * 1000;
            return luminance;
        } catch (error) {
            player.nextRead = GLib.get_monotonic_time() + 5 * GLib.USEC_PER_SEC;
            if (!player.failed) {
                player.failed = true;
                console.warn(`[RainClock] Hidamari sampling unavailable: ${error.message}`);
            }
            return null;
        }
    }

    reset() {
        for (const player of this._players) {
            if (player.damageId)
                player.actor.disconnect(player.damageId);
            player.damageId = null;
            player.sample = null;
            player.nextRead = 0;
            player.unchanged = 0;
            player.last = null;
        }
    }

    destroy() {
        this.reset();
        for (const player of this._players)
            player.actor.disconnect(player.destroyId);
        this._players = [];
    }
}
