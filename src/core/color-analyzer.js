function backgroundColor(value) {
    // GNOME stores colors with either 8 or 16 bits per channel.
    if (!/^#(?:[a-f0-9]{3}|[a-f0-9]{6}|[a-f0-9]{12})$/i.test(value))
        return [0, 0, 0];

    const digits = (value.length - 1) / 3;
    return [0, 1, 2].map(i => {
        const channel = value.slice(1 + i * digits, 1 + (i + 1) * digits);
        return parseInt(channel, 16) * 255 / (16 ** digits - 1);
    });
}

function imageBounds(image, mode, monitor, desktop) {
    const { width, height } = monitor;
    if (mode === 'stretched')
        return { x: 0, y: 0, width, height };

    if (mode === 'spanned')
        return { x: -monitor.x, y: -monitor.y, width: desktop.width, height: desktop.height };

    if (mode === 'wallpaper') {
        // Mutter anchors the pattern at the desktop center in texture coordinates.
        const x = (desktop.width - image.sourceWidth) / 2 - monitor.x;
        const y = (desktop.height - image.sourceHeight) / 2 - monitor.y;
        return {
            x: x * width / image.sourceWidth,
            y: y * height / image.sourceHeight,
            width,
            height,
        };
    }

    let scale = 1;
    const sx = width / image.sourceWidth;
    const sy = height / image.sourceHeight;
    if (mode === 'zoom')
        scale = Math.max(sx, sy);
    else if (mode === 'scaled')
        scale = Math.min(sx, sy);

    const w = image.sourceWidth * scale;
    const h = image.sourceHeight * scale;
    return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}

function linear(channel) {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function rgbLuminance(r, g, b) {
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function getSampleBounds(clock, monitor, padding) {
    const dx = clock.width * padding / 2;
    const dy = clock.height * padding / 2;
    const left = Math.max(0, clock.x - dx);
    const top = Math.max(0, clock.y - dy);
    const right = Math.min(monitor.width, clock.x + clock.width + dx);
    const bottom = Math.min(monitor.height, clock.y + clock.height + dy);
    return right > left && bottom > top ? { left, top, right, bottom } : null;
}

export function getLuminance(background, clock, monitor, desktop, padding) {
    const region = getSampleBounds(clock, monitor, padding);
    if (!region)
        return null;

    const { left, top, right, bottom } = region;
    const { mode, image, shading } = background;
    const bounds = image && imageBounds(image, mode, monitor, desktop);
    const primary = backgroundColor(background.primary);
    const secondary = backgroundColor(background.secondary);
    const rgb = [0, 0, 0];

    // Sample in screen space so cropping, borders and partial visibility are respected.
    const cols = Math.min(48, Math.ceil(right - left));
    const rows = Math.min(48, Math.ceil(bottom - top));
    for (let j = 0; j < rows; j++) {
        const y = top + (j + 0.5) * (bottom - top) / rows;
        for (let i = 0; i < cols; i++) {
            const x = left + (i + 0.5) * (right - left) / cols;
            let alpha = 0;
            if (image) {
                let u = (x - bounds.x) / bounds.width;
                let v = (y - bounds.y) / bounds.height;
                if (mode === 'wallpaper') {
                    u -= Math.floor(u);
                    v -= Math.floor(v);
                }

                if (u >= 0 && u < 1 && v >= 0 && v < 1) {
                    const offset = Math.floor(v * image.height) * image.stride +
                        Math.floor(u * image.width) * image.channels;
                    alpha = image.channels === 4 ? image.pixels[offset + 3] / 255 : 1;
                    for (let c = 0; c < 3; c++)
                        rgb[c] += image.pixels[offset + c] * alpha;
                }
            }

            if (alpha < 1) {
                let mix = 0;
                if (shading === 'horizontal')
                    mix = x / monitor.width;
                else if (shading === 'vertical')
                    mix = y / monitor.height;
                for (let c = 0; c < 3; c++)
                    rgb[c] += (primary[c] + (secondary[c] - primary[c]) * mix) * (1 - alpha);
            }
        }
    }

    return rgbLuminance(...rgb.map(total => total / (cols * rows)));
}

export class WallpaperColorAnalyzer {
    constructor(settings) {
        this._settings = settings;
    }

    get padding() {
        return Math.max(0, Math.min(1, this._settings.get_double('center-region-size')));
    }

    getTextColor(background, clock, monitor, desktop) {
        return this.colorFor(getLuminance(background, clock, monitor, desktop, this.padding));
    }

    colorFor(luminance, previous = null) {
        if (luminance === null)
            return null;

        const dark = this._settings.get_double('dark-threshold');
        const light = this._settings.get_double('light-threshold');
        const lightText = this._settings.get_string('light-text-color');
        const darkText = this._settings.get_string('dark-text-color');

        // Keep the current video color when brightness hovers near a threshold.
        const band = previous ? Math.max(0, Math.min(0.03, (light - dark) / 4)) : 0;
        if (luminance < dark + (previous === lightText ? band : -Math.min(band, dark / 2)))
            return lightText;
        if (luminance >= light + (previous === darkText ? -band : Math.min(band, 1 - light)))
            return darkText;
        return this._settings.get_string('mid-text-color');
    }
}
