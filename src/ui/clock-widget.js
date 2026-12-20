import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { createStyle } from '../styles/style-registry.js';

const DAYS = [
    'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY',
    'THURSDAY', 'FRIDAY', 'SATURDAY'
];

const MONTHS = [
    'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
    'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'
];

export class ClockWidget {
    constructor(settings, defaults, onCreate, onPositioned, onDesktops) {
        this._settings = settings;
        this._defaults = defaults;
        this._primary = null;
        this._extras = [];
        this._onCreate = onCreate;
        this._onPositioned = onPositioned;
        this._onDesktops = onDesktops;
        this._desktopSignals = [];
        this._desktopSyncId = null;
        this._allocationId = null;
        this._layoutId = null;
    }

    create(textColor) {
        const monitor = Main.layoutManager.primaryMonitor;
        const styleId = this._settings.get_string('style');

        this._primary = this._createContainer(styleId, monitor, textColor);
        this._connectInitialAllocation();

        this._onCreate?.(this._primary.container);

        this._rebuildExtraMonitors(textColor);
        this._connectDesktopSignals();
        this._syncDesktopStack();

        this.update();
        this.reposition();

        return this._primary;
    }

    setStyle(styleId) {
        if (!this._primary)
            return;

        this._disconnectInitialAllocation();

        this._replaceStyle(this._primary, styleId);

        for (const extra of this._extras)
            this._replaceStyle(extra, styleId);

        this._connectInitialAllocation();

        this.update();
        this.reposition();
    }

    get colorRegions() {
        if (!this._primary || this._allocationId || this._layoutId)
            return [];

        return [this._primary, ...this._extras].filter(widget => widget.monitor);
    }

    setColor(widget, color) {
        if (!color || color === widget.textColor)
            return;

        widget.style.updateColor(color);
        widget.textColor = color;
    }

    update() {
        if (!this._primary)
            return;

        const now = new Date();
        const day = DAYS[now.getDay()];
        const dd = String(now.getDate()).padStart(2, '0');
        const dateFormat = this._settings.get_string('date-format');
        let date;

        if (dateFormat === 'numeric') {
            const mm = String(now.getMonth() + 1).padStart(2, '0');
            date = `${dd}.${mm}.${now.getFullYear()}`;
        } else {
            date = `${dd} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
        }

        const hours = now.getHours();
        const mins = String(now.getMinutes()).padStart(2, '0');
        let time;

        if (this._settings.get_boolean('use-24h')) {
            time = `${String(hours).padStart(2, '0')}:${mins}`;
        } else {
            const ampm = hours < 12 ? 'AM' : 'PM';
            const h12 = hours % 12 || 12;
            time = `${String(h12).padStart(2, '0')}:${mins} ${ampm}`;
        }

        const data = {
            day,
            date,
            time: `${this._defaults.timeChar} ${time} ${this._defaults.timeChar}`,
        };

        this._primary.style.update(data);

        for (const extra of this._extras)
            extra.style.update(data);
    }

    refreshMonitors() {
        if (!this._primary)
            return;

        this._primary.monitor = Main.layoutManager.primaryMonitor;
        this._rebuildExtraMonitors(this._primary.textColor);
        this._syncDesktopStack();
        this.update();
        this.reposition();
    }

    reposition() {
        if (!this._primary)
            return;

        if (this._allocationId || this._layoutId)
            return;

        this._positionCurrentWidgets();
        this._onPositioned();
    }

    destroy() {
        this._disconnectInitialAllocation();
        this._disconnectDesktopSignals();

        for (const extra of this._extras) {
            extra.style.destroy();
            extra.container.destroy();
        }

        this._extras = [];

        this._primary?.style?.destroy();
        this._primary?.container?.destroy();

        this._primary = null;
    }

    _connectInitialAllocation() {
        const { clock } = this._primary;
        this._allocationId = clock.connect('notify::allocation', () => {
            clock.disconnect(this._allocationId);
            this._allocationId = null;

            // Measure styled text after allocation, without resizing during layout.
            this._layoutId = global.compositor.get_laters().add(
                Meta.LaterType.BEFORE_REDRAW,
                () => {
                    this._layoutId = null;
                    this.reposition();
                    return GLib.SOURCE_REMOVE;
                }
            );
        });
    }

    _disconnectInitialAllocation() {
        if (this._allocationId) {
            this._primary.clock.disconnect(this._allocationId);
            this._allocationId = null;
        }

        if (this._layoutId) {
            global.compositor.get_laters().remove(this._layoutId);
            this._layoutId = null;
        }
    }

    _positionCurrentWidgets() {
        const position = this._settings.get_string('position');
        const marginX = this._settings.get_int('margin-x');
        const marginY = this._settings.get_int('margin-y');
        const offsetX = this._settings.get_int('offset-x');
        const offsetY = this._settings.get_int('offset-y');

        this._positionContainer(this._primary, position, marginX, marginY, offsetX, offsetY);

        for (const extra of this._extras)
            this._positionContainer(extra, position, marginX, marginY, offsetX, offsetY);
    }

    _rebuildExtraMonitors(textColor) {
        for (const extra of this._extras) {
            extra.style.destroy();
            extra.container.destroy();
        }

        this._extras = [];

        const styleId = this._settings.get_string('style');
        const primaryIndex = Main.layoutManager.primaryIndex;
        const monitors = Main.layoutManager.monitors;

        for (let i = 0; i < monitors.length; i++) {
            if (i === primaryIndex)
                continue;

            const monitor = monitors[i];

            const widget = this._createContainer(
                styleId,
                monitor,
                textColor
            );

            this._extras.push(widget);
        }
    }

    _connectDesktopSignals() {
        const schedule = () => this._scheduleDesktopSync();
        this._desktopSignals = [
            [global.display, global.display.connect('restacked', schedule)],
            [global.window_manager, global.window_manager.connect('map', schedule)],
            [global.window_manager, global.window_manager.connect('destroy', schedule)],
        ];
    }

    _disconnectDesktopSignals() {
        for (const [source, id] of this._desktopSignals)
            source.disconnect(id);
        this._desktopSignals = [];

        if (this._desktopSyncId) {
            global.compositor.get_laters().remove(this._desktopSyncId);
            this._desktopSyncId = null;
        }
    }

    _scheduleDesktopSync() {
        if (this._desktopSyncId)
            return;

        // Read the final stack after Mutter has processed this frame's changes.
        this._desktopSyncId = global.compositor.get_laters().add(
            Meta.LaterType.BEFORE_REDRAW,
            () => {
                this._desktopSyncId = null;
                this._syncDesktopStack();
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _syncDesktopStack() {
        const group = global.window_group;
        const desktops = [];

        // Hidamari can map the next wallpaper before retiring the previous one.
        // Keep clocks independent of both windows, above the topmost desktop.
        for (const actor of group.get_children()) {
            if (actor instanceof Meta.WindowActor &&
                actor.get_meta_window()?.get_window_type() === Meta.WindowType.DESKTOP)
                desktops.push(actor);
        }

        this._onDesktops(desktops);
        let sibling = desktops.at(-1) ?? Main.layoutManager._backgroundGroup;
        for (const { container } of [this._primary, ...this._extras]) {
            if (!container.get_parent())
                group.insert_child_above(container, sibling);
            else if (container.get_previous_sibling() !== sibling)
                group.set_child_above_sibling(container, sibling);

            sibling = container;
        }
    }

    _createContainer(styleId, monitor, textColor) {
        const container = new St.Widget({
            name: 'RainClockMonitor',
            style_class: 'rain-clock-container',
            layout_manager: new Clutter.FixedLayout(),
            reactive: false,
            can_focus: false,
            track_hover: false,
            width: monitor.width,
            height: monitor.height,
        });

        const style = createStyle(styleId, this._defaults);
        const clock = style.create(
            this._getScaledMonitorHeight(monitor),
            textColor
        );

        container.add_child(clock);

        return {
            container,
            clock,
            style,
            monitor,
            textColor,
        };
    }

    _replaceStyle(widget, styleId) {
        const oldStyle = widget.style;

        const style = createStyle(styleId, this._defaults);
        const clock = style.create(
            this._getScaledMonitorHeight(widget.monitor),
            widget.textColor
        );

        widget.container.remove_child(widget.clock);
        oldStyle.destroy();

        widget.container.add_child(clock);

        widget.style = style;
        widget.clock = clock;
    }

    _getScaledMonitorHeight(monitor) {
        const configuredScale = this._settings.get_double('clock-scale');
        const clockScale = Number.isFinite(configuredScale) && configuredScale > 0
            ? configuredScale
            : 1;
        const monitorHeight = monitor.height || this._defaults.scaling.baseHeight;

        return monitorHeight * clockScale;
    }

    _getClockSize(clock) {
        const getPositiveFinite = values => values.find(
            value => Number.isFinite(value) && value > 0
        ) ?? 1;

        try {
            const [minWidth, naturalWidth] = clock.get_preferred_width(-1);
            const width = getPositiveFinite([
                naturalWidth,
                minWidth,
                clock.width,
            ]);
            const [minHeight, naturalHeight] = clock.get_preferred_height(width);
            const height = getPositiveFinite([
                naturalHeight,
                minHeight,
                clock.height,
            ]);

            return { width, height };
        } catch {
            return {
                width: getPositiveFinite([clock.width]),
                height: getPositiveFinite([clock.height]),
            };
        }
    }

    _positionContainer(widget, position, marginX, marginY, offsetX, offsetY) {
        const { container, clock, monitor } = widget;

        if (!container || !clock || !monitor)
            return;

        const monitorGeometry = [monitor.x, monitor.y, monitor.width, monitor.height];

        if (!monitorGeometry.every(Number.isFinite) || monitor.width <= 0 || monitor.height <= 0)
            return;

        container.set_size(monitor.width, monitor.height);

        container.set_position(Math.round(monitor.x), Math.round(monitor.y));

        const { width, height } = this._getClockSize(clock);
        clock.set_size(width, height);

        let x;
        let y;

        switch (position) {
            case 'top-left':
                x = marginX;
                y = marginY;
                break;

            case 'top':
                x = (monitor.width - width) / 2 + offsetX;
                y = marginY;
                break;

            case 'top-right':
                x = monitor.width - width - marginX;
                y = marginY;
                break;

            case 'left':
                x = marginX;
                y = (monitor.height - height) / 2 + offsetY;
                break;

            case 'center':
                x = (monitor.width - width) / 2 + offsetX;
                y = (monitor.height - height) / 2 + offsetY;
                break;

            case 'right':
                x = monitor.width - width - marginX;
                y = (monitor.height - height) / 2 + offsetY;
                break;

            case 'bottom-left':
                x = marginX;
                y = monitor.height - height - marginY;
                break;

            case 'bottom':
                x = (monitor.width - width) / 2 + offsetX;
                y = monitor.height - height - marginY;
                break;

            case 'bottom-right':
                x = monitor.width - width - marginX;
                y = monitor.height - height - marginY;
                break;

            default:
                x = (monitor.width - width) / 2 + offsetX;
                y = (monitor.height - height) / 2 + offsetY;
                break;
        }

        if (![x, y, width, height].every(Number.isFinite))
            return;

        clock.set_position(Math.round(x), Math.round(y));

    }
}
