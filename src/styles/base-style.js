import Clutter from 'gi://Clutter';

import Pango from 'gi://Pango';

import St from 'gi://St';

export class BaseStyle {
    constructor(defaults) {
        this._defaults = defaults;
        this._root = null;
        this._monitorHeight = defaults.scaling.baseHeight;
        this._textColor = '#282828';
        this._labelColors = new Map();
    }

    create(monitorHeight, textColor) {
        throw new Error('Style must implement create()');
    }

    update(data) {}

    updateColor(textColor) {
        this._textColor = textColor;
    }

    destroy() {
        for (const [label, state] of this._labelColors)
            label.disconnect(state.signal);
        this._labelColors.clear();
        this._root?.destroy();
        this._root = null;
    }

    _setText(label, markup) {
        const text = label.clutter_text;
        let state = this._labelColors.get(label);
        if (!markup.includes('<span ')) {
            if (state) {
                label.disconnect(state.signal);
                text.set_attributes(state.base);
                this._labelColors.delete(label);
            }
            label.set_text(markup);
            return;
        }

        const [, colors, value] = Pango.parse_markup(markup, -1, '');
        label.set_text(value);
        if (!state) {
            state = { base: text.get_attributes() };
            this._labelColors.set(label, state);
            state.signal = label.connect_after('style-changed', () => {
                state.base = text.get_attributes();
                this._applyColors(text, state);
            });
        }
        state.colors = colors;
        this._applyColors(text, state);
    }

    _applyColors(text, { base, colors }) {
        // St.Label also sets a foreground at index zero. Replace only the colored ranges.
        const attrs = base?.copy() ?? new Pango.AttrList();
        for (const attr of colors.get_attributes())
            attrs.change(attr);
        text.set_attributes(attrs);
    }

    _buildStyles(monitorHeight, textColor) {
        const scale = monitorHeight / this._defaults.scaling.baseHeight;
        const daySize = Math.round(this._defaults.day.baseSize * scale);
        const dayLetterSpacing = Math.round(this._defaults.day.baseLetterSpacing * scale);
        const subSize = Math.round(this._defaults.secondary.baseSize * scale);
        const subLetterSpacing = Math.round(this._defaults.secondary.baseLetterSpacing * scale);
        const datePadding = Math.round(this._defaults.secondary.datePaddingTop * scale);
        const timePadding = Math.round(this._defaults.secondary.timePaddingTop * scale);

        return {
            day:
                `font-family: ${this._defaults.day.fontFamily}, sans-serif; ` +
                `font-size: ${daySize}px; ` +
                `color: ${textColor}; ` +
                `letter-spacing: ${dayLetterSpacing}px; ` +
                `text-align: center;`,

            date:
                `font-family: ${this._defaults.secondary.fontFamily}, sans-serif; ` +
                `font-size: ${subSize}px; ` +
                `color: ${textColor}; ` +
                `letter-spacing: ${subLetterSpacing}px; ` +
                `text-align: center; ` +
                `padding-top: ${datePadding}px;`,

            time:
                `font-family: ${this._defaults.secondary.fontFamily}, sans-serif; ` +
                `font-size: ${subSize}px; ` +
                `color: ${textColor}; ` +
                `letter-spacing: ${subLetterSpacing}px; ` +
                `text-align: center; ` +
                `padding-top: ${timePadding}px;`,
        };
    }

    _createLabel(style) {
        const label = new St.Label({
            style,
            x_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });

        label.style_class = 'rain-clock-label';

        if (label.clutter_text)
            label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;

        return label;
    }
}