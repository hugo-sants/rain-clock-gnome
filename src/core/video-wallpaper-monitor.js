import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';

import { getSampleBounds, rgbLuminance } from './color-analyzer.js';

const HQP_PLAYER = 'io.github.hugo_sants.HyprQuickPaper.Player';
const HQP_PATH = '/io/github/hugo_sants/HyprQuickPaper/Player';
const HIDAMARI = 'io.github.jeffshee.Hidamari';
const SIZE = 32;
const HAS_DAMAGE_SIGNAL = GObject.signal_lookup('damaged', Meta.WindowActor.$gtype) !== 0;

function due(player) {
    return !player.damageId && player.actor.mapped &&
        GLib.get_monotonic_time() >= player.nextRead;
}

function isVideoWallpaper(actor) {
    const window = actor.get_meta_window();
    const id = window.get_gtk_application_id();
    return id === HQP_PLAYER || id === `${HIDAMARI}.player` ||
        window.get_sandboxed_app_id?.() === HIDAMARI ||
        window.get_wm_class()?.toLowerCase() === 'hidamari';
}

function videoFrame({ actor, hyprQuickPaper }, bounds) {
    const left = bounds.left - actor.x;
    const top = bounds.top - actor.y;
    const right = bounds.right - actor.x;
    const bottom = bounds.bottom - actor.y;

    if (hyprQuickPaper) {
        // Wayland video is an NV12 subsurface above an empty GTK surface.
        // Let Mutter composite only the clock region, including any scaling.
        const x = Math.floor(left);
        const y = Math.floor(top);
        const clip = new Mtk.Rectangle({
            x, y,
            width: Math.ceil(right) - x,
            height: Math.ceil(bottom) - y,
        });
        const content = actor.paint_to_content(clip);
        const texture = content?.get_texture();
        return texture ? { texture, coords: [0, 0, 1, 1] } : null;
    }

    const source = actor.get_texture()?.get_texture();
    if (!source || (source.get_n_planes && source.get_n_planes() !== 1))
        return null;

    return {
        texture: source.get_plane ? source.get_plane(0) : source,
        coords: [left / actor.width, top / actor.height, right / actor.width, bottom / actor.height],
    };
}

class VideoSample {
    constructor(context) {
        this._texture = Cogl.Texture2D.new_with_size(context, SIZE, SIZE);
        this._buffer = Cogl.Offscreen.new_with_texture(this._texture);
        this._buffer.allocate();
        this._buffer.orthographic(0, 0, SIZE, SIZE, -1, 1);
        this._pipeline = Cogl.Pipeline.new(context);
    }

    async read({ texture, coords }) {
        const pipeline = this._pipeline;
        pipeline.set_layer_texture(0, texture);
        try {
            pipeline.set_layer_filters(0, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
            this._buffer.draw_textured_rectangle(pipeline, 0, 0, SIZE, SIZE, ...coords);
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

export class VideoWallpaperMonitor {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._players = [];
    }

    sync(desktops) {
        const actors = desktops.filter(isVideoWallpaper).reverse();
        if (actors.length === this._players.length &&
            actors.every((actor, i) => actor === this._players[i].actor))
            return;

        this.destroy();
        this._players = actors.map(actor => {
            const hyprQuickPaper = actor.get_meta_window().get_gtk_application_id() === HQP_PLAYER;
            const player = { actor, hyprQuickPaper, nextRead: 0, unchanged: 0 };
            if (hyprQuickPaper) {
                // The player reuses its window across videos, including when paused.
                player.readyId = Gio.DBus.session.signal_subscribe(
                    HQP_PLAYER, HQP_PLAYER, 'Ready', HQP_PATH, null, Gio.DBusSignalFlags.NONE,
                    () => this._onChanged()
                );
                player.removedId = actor.connect('child-removed', () => this._onChanged());
            }
            player.destroyId = actor.connect('destroy', () => {
                if (player.readyId)
                    Gio.DBus.session.signal_unsubscribe(player.readyId);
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

        // HyprQuickPaper temporarily overlays the previous wallpaper during a fade.
        // Keep the current color until the overlay is removed.
        const transitioning = player.hyprQuickPaper && player.actor.get_children().some(child =>
            child.visible && (child.content instanceof Meta.BackgroundContent ||
                child.content instanceof Clutter.TextureContent));
        return { player, bounds, transitioning };
    }

    async sample({ player, bounds }) {
        const { actor } = player;
        try {
            const frame = videoFrame(player, bounds);
            if (!frame)
                return null;

            player.sample ??= new VideoSample(frame.texture.get_context());

            // Listen only until the next frame, never on every video frame.
            if (HAS_DAMAGE_SIGNAL && !player.damageId) {
                player.damageId = actor.connect('damaged', () => {
                    actor.disconnect(player.damageId);
                    player.damageId = null;
                });
            }
            const luminance = await player.sample.read(frame);
            // Players can keep presenting the same frame even while paused.
            player.unchanged = player.last === luminance ? player.unchanged + 1 : 0;
            player.last = luminance;
            const delay = player.unchanged >= 3 ? 1500 : 500;
            player.nextRead = GLib.get_monotonic_time() + delay * 1000;
            return luminance;
        } catch (error) {
            player.nextRead = GLib.get_monotonic_time() + 5 * GLib.USEC_PER_SEC;
            if (!player.failed) {
                player.failed = true;
                console.warn(`[RainClock] Video wallpaper sampling unavailable: ${error.message}`);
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
        for (const player of this._players) {
            if (player.readyId)
                Gio.DBus.session.signal_unsubscribe(player.readyId);
            if (player.removedId)
                player.actor.disconnect(player.removedId);
            player.actor.disconnect(player.destroyId);
        }
        this._players = [];
    }
}
