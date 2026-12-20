import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';

const BACKGROUND_KEYS = [
    'picture-uri', 'picture-uri-dark', 'picture-options',
    'primary-color', 'secondary-color', 'color-shading-type',
];

function loadImage(file, size, nativeSize) {
    const preview = GdkPixbuf.Pixbuf.new_from_file_at_scale(file.get_path(), size, size, true);
    const image = preview.apply_embedded_orientation();
    let sourceWidth = image.width;
    let sourceHeight = image.height;
    if (nativeSize) {
        const [, width, height] = GdkPixbuf.Pixbuf.get_file_info(file.get_path());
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
        this._changedId = this._settings.connect('changed', (_settings, key) => {
            if (BACKGROUND_KEYS.includes(key))
                onChanged();
        });
        this._schemeId = this._interface.connect('changed::color-scheme', onChanged);
    }

    getBackground() {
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
            const nativeSize = mode === 'centered' || mode === 'wallpaper';
            background.image = loadImage(file, this._size, nativeSize);
            return background;
        } catch (error) {
            console.warn(`[RainClock] Could not read wallpaper: ${error.message}`);
            return null;
        }
    }

    destroy() {
        this._settings.disconnect(this._changedId);
        this._interface.disconnect(this._schemeId);
    }
}
