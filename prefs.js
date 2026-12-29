import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import { PART_COLORS } from './src/clock-parts.js';
import { STYLE_OPTIONS } from './src/styles/style-options.js';
import { getPositionMovement, POSITION_DEFAULTS, POSITION_OPTIONS, POSITION_STEP } from './src/position-config.js';

export default class RainClockPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        this._addAppearancePage(window, settings);
        this._addGeneralPage(window, settings);
    }

    _addAppearancePage(window, settings) {
        const appearancePage = new Adw.PreferencesPage({
            title: 'Appearance',
            icon_name: 'applications-graphics-symbolic',
        });

        window.add(appearancePage);

        const styleGroup = new Adw.PreferencesGroup({
            title: 'Style',
        });

        appearancePage.add(styleGroup);

        const styleNames = STYLE_OPTIONS.map(style => style.name);
        const styleIds = STYLE_OPTIONS.map(style => style.id);

        const styleRow = new Adw.ComboRow({
            title: 'Style',
            subtitle: 'Choose the visual style of the clock.',
            model: Gtk.StringList.new(styleNames),
        });

        styleRow.set_selected(
            Math.max(0, styleIds.indexOf(settings.get_string('style')))
        );

        styleRow.connect('notify::selected', () => {
            settings.set_string('style', styleIds[styleRow.get_selected()]);
        });

        styleGroup.add(styleRow);

        const layoutGroup = new Adw.PreferencesGroup({
            title: 'Layout',
        });

        appearancePage.add(layoutGroup);

        const positionRow = new Adw.ComboRow({
            title: 'Position',
            subtitle: 'Choose the clock alignment on the desktop.',
            model: Gtk.StringList.new(POSITION_OPTIONS.map(position => position.name)),
        });

        positionRow.set_selected(
            Math.max(0, POSITION_OPTIONS.findIndex(
                position => position.id === settings.get_string('position')
            ))
        );

        positionRow.connect('notify::selected', () => {
            const position = POSITION_OPTIONS[positionRow.get_selected()];

            if (!position)
                return;

            for (const [key, value] of Object.entries(POSITION_DEFAULTS))
                settings.set_int(key, value);

            settings.set_string('position', position.id);
        });

        layoutGroup.add(positionRow);

        const clockSizeRow = new Adw.ActionRow({
            title: 'Clock size',
            subtitle: 'Scale the clock proportionally.',
        });

        const clockSizeLabel = new Gtk.Label({
            label: `${Math.round(settings.get_double('clock-scale') * 100)}%`,
            width_chars: 4,
            xalign: 1,
            valign: Gtk.Align.CENTER,
        });

        const clockSizeControls = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 6,
            valign: Gtk.Align.CENTER,
        });

        const decreaseClockSizeButton = new Gtk.Button({
            label: '−',
            tooltip_text: 'Decrease clock size',
            valign: Gtk.Align.CENTER,
        });
        const increaseClockSizeButton = new Gtk.Button({
            label: '+',
            tooltip_text: 'Increase clock size',
            valign: Gtk.Align.CENTER,
        });

        decreaseClockSizeButton.set_size_request(32, 32);
        increaseClockSizeButton.set_size_request(32, 32);

        const adjustClockSize = delta => {
            const current = Math.round(settings.get_double('clock-scale') * 100);
            const next = Math.max(50, Math.min(200, current + delta));

            if (next === current)
                return;

            settings.set_double('clock-scale', next / 100);
            clockSizeLabel.set_label(`${next}%`);
        };

        decreaseClockSizeButton.connect('clicked', () => adjustClockSize(-5));
        increaseClockSizeButton.connect('clicked', () => adjustClockSize(5));

        settings.connect('changed::clock-scale', () => {
            clockSizeLabel.set_label(
                `${Math.round(settings.get_double('clock-scale') * 100)}%`
            );
        });

        clockSizeControls.append(clockSizeLabel);
        clockSizeControls.append(decreaseClockSizeButton);
        clockSizeControls.append(increaseClockSizeButton);
        clockSizeRow.add_suffix(clockSizeControls);
        layoutGroup.add(clockSizeRow);

        const adjustmentRow = new Adw.ActionRow({
            title: 'Position adjustment',
            subtitle: 'Move the clock in ' + POSITION_STEP + '-pixel steps.',
        });

        this._loadDirectionPadStyles();

        const directionGrid = new Gtk.Grid({
            column_spacing: 2,
            row_spacing: 2,
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            margin_start: 8,
            margin_end: 8,
            margin_top: 8,
            margin_bottom: 8,
        });
        directionGrid.add_css_class('rain-clock-direction-pad');

        const directionButtons = [
            { direction: 'up', icon: 'go-up-symbolic', tooltip: 'Move clock up', column: 1, row: 0 },
            { direction: 'left', icon: 'go-previous-symbolic', tooltip: 'Move clock left', column: 0, row: 1 },
            { direction: 'right', icon: 'go-next-symbolic', tooltip: 'Move clock right', column: 2, row: 1 },
            { direction: 'down', icon: 'go-down-symbolic', tooltip: 'Move clock down', column: 1, row: 2 },
        ];

        for (const item of directionButtons) {
            const button = new Gtk.Button({
                icon_name: item.icon,
                tooltip_text: item.tooltip,
                valign: Gtk.Align.CENTER,
            });

            button.add_css_class('rain-clock-direction-button');
            button.set_size_request(34, 34);
            button.connect('clicked', () => this._moveClock(settings, item.direction));

            directionGrid.attach(button, item.column, item.row, 1, 1);
        }

        adjustmentRow.add_suffix(directionGrid);
        layoutGroup.add(adjustmentRow);

        const colorGroup = new Adw.PreferencesGroup({
            title: 'Automatic color',
        });

        appearancePage.add(colorGroup);

        const autoColorRow = new Adw.SwitchRow({
            title: 'Automatic text color',
            subtitle: 'Choose a color from the palette based on the wallpaper behind the clock.',
        });

        settings.bind(
            'auto-color',
            autoColorRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );

        colorGroup.add(autoColorRow);

        const colorDialog = new Gtk.ColorDialog({
            with_alpha: false,
        });

        const fixedRow = this._addColorEntry(
            colorGroup,
            settings,
            colorDialog,
            'fixed-text-color',
            'Fixed text color',
            'Used for all parts without an individual color.',
            'mid-text-color'
        );

        settings.bind(
            'auto-color',
            fixedRow,
            'sensitive',
            Gio.SettingsBindFlags.GET | Gio.SettingsBindFlags.INVERT_BOOLEAN
        );

        const colorsGroup = new Adw.PreferencesGroup({
            title: 'Color palette',
        });

        appearancePage.add(colorsGroup);

        settings.bind('auto-color', colorsGroup, 'sensitive', Gio.SettingsBindFlags.GET);

        this._addColorEntry(
            colorsGroup,
            settings,
            colorDialog,
            'dark-text-color',
            'Dark text',
            'Used on bright wallpapers.'
        );

        this._addColorEntry(
            colorsGroup,
            settings,
            colorDialog,
            'mid-text-color',
            'Mid text',
            'Used on medium-brightness wallpapers.'
        );

        this._addColorEntry(
            colorsGroup,
            settings,
            colorDialog,
            'light-text-color',
            'Light text',
            'Used on dark wallpapers.'
        );

        const partsGroup = new Adw.PreferencesGroup({
            title: 'Individual colors',
            description: 'Turn on a fixed color for any part. Turn it off to follow the clock color again.',
        });
        appearancePage.add(partsGroup);

        for (const [key, title] of Object.entries(PART_COLORS))
            this._addPartColor(partsGroup, settings, colorDialog, key, title);
    }

    _addGeneralPage(window, settings) {
        const generalPage = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });

        window.add(generalPage);

        const timeGroup = new Adw.PreferencesGroup({
            title: 'Time and date',
        });

        generalPage.add(timeGroup);

        const use24hRow = new Adw.SwitchRow({
            title: '24-hour format',
            subtitle: 'Use 24-hour time instead of AM/PM.',
        });

        settings.bind(
            'use-24h',
            use24hRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );

        timeGroup.add(use24hRow);

        const dateFormatRow = new Adw.ComboRow({
            title: 'Date format',
            subtitle: 'Choose how the date is displayed.',
            model: Gtk.StringList.new([
                '01 MAY 2026',
                '01.05.2026',
            ]),
        });

        dateFormatRow.set_selected(
            settings.get_string('date-format') === 'numeric' ? 1 : 0
        );

        dateFormatRow.connect('notify::selected', () => {
            settings.set_string(
                'date-format',
                dateFormatRow.get_selected() === 1 ? 'numeric' : 'text'
            );
        });

        timeGroup.add(dateFormatRow);

        const regionGroup = new Adw.PreferencesGroup({
            title: 'Extra area around the clock',
            description: 'Adjust how much of the wallpaper is sampled for automatic color, including HyprQuickPaper and Hidamari videos.',
        });

        generalPage.add(regionGroup);

        const regionRow = new Adw.SpinRow({
            title: 'Extra area (%)',
            subtitle: 'A value of 20% adds 10% on each side of the clock.',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 100,
                step_increment: 1,
                value: settings.get_double('center-region-size') * 100,
            }),
        });

        regionRow.connect('notify::value', () => {
            settings.set_double(
                'center-region-size',
                regionRow.get_value() / 100
            );
        });

        regionGroup.add(regionRow);

        const thresholdGroup = new Adw.PreferencesGroup({
            title: 'Luminance threshold',
        });

        generalPage.add(thresholdGroup);

        const darkThresholdRow = new Adw.SpinRow({
            title: 'Dark threshold',
            subtitle: 'Below this value the light text color is used.',
            adjustment: new Gtk.Adjustment({
                lower: 0,
                upper: 1,
                step_increment: 0.01,
                value: settings.get_double('dark-threshold'),
            }),
            digits: 2,
        });

        darkThresholdRow.connect('notify::value', () => {
            settings.set_double(
                'dark-threshold',
                darkThresholdRow.get_value()
            );
        });

        thresholdGroup.add(darkThresholdRow);

        const lightThresholdRow = new Adw.SpinRow({
            title: 'Light threshold',
            subtitle: 'At or above this value the dark text color is used.',
            adjustment: new Gtk.Adjustment({
                lower: 0,
                upper: 1,
                step_increment: 0.01,
                value: settings.get_double('light-threshold'),
            }),
            digits: 2,
        });

        lightThresholdRow.connect('notify::value', () => {
            settings.set_double(
                'light-threshold',
                lightThresholdRow.get_value()
            );
        });

        thresholdGroup.add(lightThresholdRow);
    }

    _addPartColor(group, settings, dialog, key, title) {
        const row = new Adw.ActionRow({ title });
        const toggle = new Gtk.Switch({
            valign: Gtk.Align.CENTER,
            tooltip_text: `Use a fixed color for ${title.toLowerCase()}`,
        });
        const button = new Gtk.ColorDialogButton({
            dialog,
            valign: Gtk.Align.CENTER,
            tooltip_text: `Choose the ${title.toLowerCase()} color`,
        });
        row.add_suffix(button);
        row.add_suffix(toggle);
        row.activatable_widget = toggle;
        group.add(row);

        const isColor = value => /^#[0-9a-f]{6}$/i.test(value);
        const savedColors = () => settings.get_value('saved-part-colors').deepUnpack();
        const sync = () => {
            const value = settings.get_string(key);
            const active = isColor(value);
            const saved = active ? value : savedColors()[key];
            const color = isColor(saved) ? saved : settings.get_string('mid-text-color');

            button.sensitive = active;
            row.subtitle = color.toUpperCase();
            if (this._rgbaToHex(button.get_rgba()) !== color.toLowerCase())
                button.set_rgba(this._hexToRgba(color));
            toggle.active = active;
        };

        sync();
        toggle.connect('notify::active', () => {
            const value = settings.get_string(key);
            if (toggle.active === isColor(value))
                return;

            if (toggle.active) {
                settings.set_string(key, this._rgbaToHex(button.get_rgba()));
            } else {
                const colors = savedColors();
                colors[key] = value;
                settings.set_value('saved-part-colors', new GLib.Variant('a{ss}', colors));
                settings.reset(key);
            }
        });
        button.connect('notify::rgba', () => {
            const value = this._rgbaToHex(button.get_rgba());
            if (button.sensitive && value !== settings.get_string(key).toLowerCase())
                settings.set_string(key, value);
        });
        settings.connect(`changed::${key}`, sync);
        settings.connect('changed::mid-text-color', sync);
        settings.connect('changed::saved-part-colors', () => {
            if (!settings.get_string(key))
                sync();
        });
    }

    _loadDirectionPadStyles() {
        if (this._directionPadCssProvider)
            return;

        const provider = new Gtk.CssProvider();
        provider.load_from_data(`
            .rain-clock-direction-button {
                border-radius: 5px;
                min-width: 34px;
                min-height: 34px;
                padding: 0;
            }
        `, -1);

        Gtk.StyleContext.add_provider_for_display(
            Gdk.Display.get_default(),
            provider,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
        );

        this._directionPadCssProvider = provider;
    }

    _moveClock(settings, direction) {
        const movement = getPositionMovement(
            settings.get_string('position'),
            direction
        );

        if (!movement)
            return;

        const { key, delta } = movement;
        const current = settings.get_int(key);
        const minimum = key.startsWith('margin-') ? 0 : -1000;
        const next = Math.max(minimum, Math.min(1000, current + delta * POSITION_STEP));

        if (next !== current)
            settings.set_int(key, next);
    }

    _addColorEntry(
        group,
        settings,
        colorDialog,
        key,
        title,
        subtitle,
        fallbackKey = null
    ) {
        const row = new Adw.ActionRow({
            title,
            subtitle,
        });

        const button = new Gtk.ColorDialogButton({
            dialog: colorDialog,
            valign: Gtk.Align.CENTER,
            tooltip_text: title,
        });

        const readColor = () => settings.get_string(key) ||
            (fallbackKey && settings.get_string(fallbackKey)) || '#282828';
        const sync = () => {
            const color = readColor();
            if (this._rgbaToHex(button.get_rgba()) !== color.toLowerCase())
                button.set_rgba(this._hexToRgba(color));
        };

        button.set_rgba(this._hexToRgba(readColor()));
        button.connect('notify::rgba', () => {
            const value = this._rgbaToHex(button.get_rgba());
            if (value !== readColor().toLowerCase())
                settings.set_string(key, value);
        });
        settings.connect(`changed::${key}`, sync);
        if (fallbackKey)
            settings.connect(`changed::${fallbackKey}`, sync);

        row.add_suffix(button);
        group.add(row);
        return row;
    }

    _hexToRgba(hex) {
        const rgba = new Gdk.RGBA();

        if (!rgba.parse(hex))
            rgba.parse('#282828');

        rgba.alpha = 1.0;

        return rgba;
    }

    _rgbaToHex(rgba) {
        const r = Math.round(rgba.red * 255);
        const g = Math.round(rgba.green * 255);
        const b = Math.round(rgba.blue * 255);

        return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
    }
}