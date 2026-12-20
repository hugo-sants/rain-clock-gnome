import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const BACKGROUND_KEYS = [
    'picture-uri', 'picture-uri-dark', 'picture-options',
    'primary-color', 'secondary-color', 'color-shading-type',
];

function readAsync(start, finish) {
    return new Promise((resolve, reject) => {
        start((_source, result) => {
            try {
                resolve(finish(result));
            } catch (error) {
                reject(error);
            }
        });
    });
}

async function loadImage(file, size, nativeSize, cancellable) {
    const stream = await readAsync(
        done => file.read_async(GLib.PRIORITY_LOW, cancellable, done),
        result => file.read_finish(result)
    );

    let preview;
    try {
        preview = await readAsync(
            done => GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
                stream, size, size, true, cancellable, done
            ),
            result => GdkPixbuf.Pixbuf.new_from_stream_finish(result)
        );
    } finally {
        stream.close(null);
    }

    const image = preview.apply_embedded_orientation();
    let sourceWidth = image.width;
    let sourceHeight = image.height;
    if (nativeSize) {
        const [, width, height] = await readAsync(
            done => GdkPixbuf.Pixbuf.get_file_info_async(file.get_path(), cancellable, done),
            result => GdkPixbuf.Pixbuf.get_file_info_finish(result)
        );
        const rotated = Number(preview.get_option('orientation')) >= 5;
        sourceWidth = rotated ? height : width;
        sourceHeight = rotated ? width : height;
    }

    return {
        width: image.width,
        height: image.height,
        sourceWidth,
        sourceHeight,
        stride: image.rowstride,
        channels: image.n_channels,
        pixels: image.get_pixels(),
    };
}

export class WallpaperMonitor {
    constructor(size, onChanged) {
        this._size = size;
        this._settings = new Gio.Settings({ schema_id: 'org.gnome.desktop.background' });
        this._interface = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
        this._changed = () => {
            this.clear();
            onChanged();
        };
        this._changedId = this._settings.connect('changed', (_settings, key) => {
            if (BACKGROUND_KEYS.includes(key))
                this._changed();
        });
        this._schemeId = this._interface.connect('changed::color-scheme', this._changed);
    }

    getBackground() {
        // Share both the in-flight read and its result across moves and monitors.
        if (!this._background) {
            this._cancellable = new Gio.Cancellable();
            this._background = this._load(this._cancellable);
        }

        return this._background;
    }

    async _load(cancellable) {
        const mode = this._settings.get_string('picture-options');
        const background = {
            mode,
            primary: this._settings.get_string('primary-color'),
            secondary: this._settings.get_string('secondary-color'),
            shading: this._settings.get_string('color-shading-type'),
        };
        const dark = this._interface.get_string('color-scheme') === 'prefer-dark';
        const uri = this._settings.get_string(dark ? 'picture-uri-dark' : 'picture-uri');
        if (mode === 'none' || !uri)
            return background;

        const file = Gio.File.new_for_commandline_arg(uri);
        if (!file.is_native())
            return null;

        try {
            this._watch = file.monitor_file(Gio.FileMonitorFlags.NONE, cancellable);
            this._watchId = this._watch.connect('changed', this._changed);
        } catch {
            // Settings changes still invalidate the preview without a file watch.
        }

        try {
            const nativeSize = mode === 'centered' || mode === 'wallpaper';
            background.image = await loadImage(file, this._size, nativeSize, cancellable);
            return background;
        } catch (error) {
            if (!cancellable.is_cancelled())
                console.warn(`[RainClock] Could not read wallpaper: ${error.message}`);
            return null;
        }
    }

    clear() {
        if (this._watch) {
            this._watch.disconnect(this._watchId);
            this._watch.cancel();
            this._watch = null;
        }
        this._cancellable?.cancel();
        this._cancellable = null;
        this._background = null;
    }

    destroy() {
        this.clear();
        this._settings.disconnect(this._changedId);
        this._interface.disconnect(this._schemeId);
    }
}
