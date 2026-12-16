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
    constructor(settings, defaults, onCreate) {
        this._settings = settings;
        this._defaults = defaults;
        this._primary = null;
        this._extras = [];
        this._onCreate = onCreate;
        this._windowCreatedId = null;
        this._desktopSyncId = null;
        this._initialLayout = true;
        this._allocationId = null;
    }

    create(textColor) {
        const monitor = Main.layoutManager.primaryMonitor;
        const styleId = this._settings.get_string('style');

        this._primary = this._createContainer(styleId, monitor, textColor);
        this._attachContainer(this._primary);
        this._connectDesktopSignals();
        this._connectInitialAllocation();

        this._onCreate?.(this._primary.container);

        this._rebuildExtraMonitors(textColor);

        this.update();
        this.reposition();

        return this._primary;
    }

    setStyle(styleId, textColor) {
        if (!this._primary)
            return;

        this._disconnectInitialAllocation();

        this._replaceStyle(this._primary, styleId, textColor);

        for (const extra of this._extras)
            this._replaceStyle(extra, styleId, textColor);

        this._initialLayout = true;
        this._connectInitialAllocation();

        this.update();
        this.reposition();
    }

    updateColor(textColor) {
        if (!this._primary)
            return;

        this._primary.style.updateColor(textColor);

        for (const extra of this._extras)
            extra.style.updateColor(textColor);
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

    refreshMonitors(textColor) {
        if (this._primary) {
            this._primary.monitor = Main.layoutManager.primaryMonitor;
            this._attachContainer(this._primary);
        }

        this._rebuildExtraMonitors(textColor);
        this.reposition();
    }

    reposition() {
        if (!this._primary)
            return;

        if (this._initialLayout) {
            this._queueInitialLayout();
            return;
        }

        this._positionCurrentWidgets();
    }

    destroy() {
        this._disconnectInitialAllocation();
        this._disconnectDesktopSignals();

        for (const widget of [this._primary, ...this._extras])
            this._removeContainer(widget);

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
        if (!this._primary)
            return;

        this._allocationId = this._primary.clock.connect('notify::allocation', () => {
            if (!this._initialLayout)
                return;

            this._initialLayout = false;
            this._disconnectInitialAllocation();
            this._positionCurrentWidgets();
        });

        this._primary.container.queue_relayout();
        this._primary.clock.queue_relayout();
    }

    _disconnectInitialAllocation() {
        if (!this._allocationId)
            return;

        try {
            this._primary?.clock?.disconnect(this._allocationId);
        } catch {
            // The clock actor may already have been destroyed.
        }

        this._allocationId = null;
    }

    _queueInitialLayout() {
        for (const widget of [this._primary, ...this._extras]) {
            widget?.container?.queue_relayout();
            widget?.clock?.queue_relayout();
        }
    }

    _positionCurrentWidgets() {
        if (this._initialLayout)
            return;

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
            this._removeContainer(extra);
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

            this._attachContainer(widget);

            this._extras.push(widget);
        }
    }

    _connectDesktopSignals() {
        if (this._windowCreatedId)
            return;

        this._windowCreatedId = global.display.connect('window-created', (_display, window) => {
            if (window.get_window_type() !== Meta.WindowType.DESKTOP)
                return;

            this._scheduleDesktopSync();
        });

        // Hidamari may already have created its desktop window before this
        // extension is enabled during session startup.
        this._scheduleDesktopSync();
    }

    _disconnectDesktopSignals() {
        if (this._desktopSyncId) {
            GLib.source_remove(this._desktopSyncId);
            this._desktopSyncId = null;
        }

        if (this._windowCreatedId) {
            global.display.disconnect(this._windowCreatedId);
            this._windowCreatedId = null;
        }

        for (const widget of [this._primary, ...this._extras])
            this._disconnectDesktopWindow(widget);
    }

    _scheduleDesktopSync(attempt = 0) {
        // A new desktop-window event restarts the retry window. This matters
        // when Hidamari restarts its player near the end of an earlier search.
        if (this._desktopSyncId) {
            if (attempt !== 0)
                return;

            GLib.source_remove(this._desktopSyncId);
            this._desktopSyncId = null;
        }

        const maxAttempts = 80;
        const retryInterval = 100;

        this._desktopSyncId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, retryInterval, () => {
            this._desktopSyncId = null;

            if (!this._primary)
                return GLib.SOURCE_REMOVE;

            const widgets = [this._primary, ...this._extras];
            let missingDesktopActor = false;

            for (const widget of widgets) {
                const desktopActor = this._findDesktopActor(widget.monitor);
                missingDesktopActor ||= !desktopActor;
                this._attachContainer(widget, desktopActor);
            }

            this._positionCurrentWidgets();

            // Hidamari restarts its player process when changing wallpaper.
            // Its new Meta.Window/WindowActor can appear after window-created.
            if (missingDesktopActor && attempt + 1 < maxAttempts)
                this._scheduleDesktopSync(attempt + 1);

            return GLib.SOURCE_REMOVE;
        });
    }

    _findDesktopActor(monitor) {
        const centerX = monitor.x + monitor.width / 2;
        const centerY = monitor.y + monitor.height / 2;

        for (const actor of global.get_window_actors()) {
            const metaWindow = actor.get_meta_window();

            if (!metaWindow || metaWindow.get_window_type() !== Meta.WindowType.DESKTOP)
                continue;

            const rect = metaWindow.get_frame_rect();

            if (
                centerX >= rect.x && centerX < rect.x + rect.width &&
                centerY >= rect.y && centerY < rect.y + rect.height
            )
                return actor;
        }

        return null;
    }

    _attachContainer(widget, desktopActor = undefined) {
        if (!widget?.container || !widget.monitor)
            return;

        const actor = desktopActor === undefined
            ? this._findDesktopActor(widget.monitor)
            : desktopActor;
        const desktopWindow = actor?.get_meta_window() ?? null;
        // Keep the clock inside the wallpaper's scene-graph branch.
        // Application windows remain above the desktop actor naturally.
        const targetParent = actor ?? Main.layoutManager._backgroundGroup;

        if (!targetParent)
            return;

        if (widget.desktopWindow !== desktopWindow || widget.desktopActor !== actor) {
            this._disconnectDesktopWindow(widget);

            if (desktopWindow) {
                widget.desktopWindow = desktopWindow;
                widget.desktopUnmanagingId = desktopWindow.connect('unmanaging', () => {
                    this._onDesktopWindowUnmanaging(widget, desktopWindow);
                });
            }

            if (actor) {
                widget.desktopActor = actor;
                widget.desktopActorDestroyId = actor.connect('destroy', () => {
                    this._onDesktopActorDestroyed(widget, actor);
                });
            }
        }

        if (widget.container.get_parent() !== targetParent) {
            widget.container.get_parent()?.remove_child(widget.container);
            targetParent.add_child(widget.container);
        }
    }

    _disconnectDesktopWindow(widget) {
        if (widget?.desktopWindow && widget.desktopUnmanagingId) {
            try {
                widget.desktopWindow.disconnect(widget.desktopUnmanagingId);
            } catch {
                // The desktop window may already be unmanaged.
            }
        }

        if (widget?.desktopActor && widget.desktopActorDestroyId) {
            try {
                widget.desktopActor.disconnect(widget.desktopActorDestroyId);
            } catch {
                // The compositor actor may already be destroyed.
            }
        }

        if (!widget)
            return;

        widget.desktopWindow = null;
        widget.desktopUnmanagingId = null;
        widget.desktopActor = null;
        widget.desktopActorDestroyId = null;
    }

    _onDesktopWindowUnmanaging(widget, desktopWindow) {
        if (widget.desktopWindow !== desktopWindow)
            return;

        this._disconnectDesktopWindow(widget);
        this._moveContainerToBackground(widget);
        this._positionCurrentWidgets();
        this._scheduleDesktopSync();
    }

    _onDesktopActorDestroyed(widget, desktopActor) {
        if (widget.desktopActor !== desktopActor)
            return;

        this._disconnectDesktopWindow(widget);
        this._moveContainerToBackground(widget);
        this._positionCurrentWidgets();
        this._scheduleDesktopSync();
    }

    _moveContainerToBackground(widget) {
        const backgroundGroup = Main.layoutManager._backgroundGroup;
        const currentParent = widget.container.get_parent();

        if (backgroundGroup && currentParent !== backgroundGroup) {
            currentParent?.remove_child(widget.container);
            backgroundGroup.add_child(widget.container);
        }
    }

    _removeContainer(widget) {
        if (!widget?.container)
            return;

        this._disconnectDesktopWindow(widget);
        widget.container.get_parent()?.remove_child(widget.container);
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
            monitor.height || this._defaults.scaling.baseHeight,
            textColor
        );

        container.add_child(clock);

        return {
            container,
            clock,
            style,
            monitor,
        };
    }

    _replaceStyle(widget, styleId, textColor) {
        const oldStyle = widget.style;

        const style = createStyle(styleId, this._defaults);

        const clock = style.create(
            widget.monitor.height || this._defaults.scaling.baseHeight,
            textColor
        );

        widget.container.remove_child(widget.clock);
        oldStyle.destroy();

        widget.container.add_child(clock);

        widget.style = style;
        widget.clock = clock;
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

        let containerX = monitor.x;
        let containerY = monitor.y;

        if (widget.desktopActor && widget.desktopWindow) {
            const desktopRect = widget.desktopWindow.get_frame_rect();
            containerX -= desktopRect.x;
            containerY -= desktopRect.y;
        }

        container.set_position(Math.round(containerX), Math.round(containerY));

        const { width, height } = this._getClockSize(clock);
        const configuredScale = this._settings.get_double('clock-scale');
        const clockScale = Number.isFinite(configuredScale) && configuredScale > 0
            ? configuredScale
            : 1;

        clock.set_size(width, height);

        const [currentScaleX, currentScaleY] = clock.get_scale();

        if (currentScaleX !== clockScale || currentScaleY !== clockScale)
            clock.set_scale(clockScale, clockScale);

        const scaledWidth = width * clockScale;
        const scaledHeight = height * clockScale;

        let x;
        let y;

        switch (position) {
            case 'top-left':
                x = marginX;
                y = marginY;
                break;

            case 'top':
                x = (monitor.width - scaledWidth) / 2 + offsetX;
                y = marginY;
                break;

            case 'top-right':
                x = monitor.width - scaledWidth - marginX;
                y = marginY;
                break;

            case 'left':
                x = marginX;
                y = (monitor.height - scaledHeight) / 2 + offsetY;
                break;

            case 'center':
                x = (monitor.width - scaledWidth) / 2 + offsetX;
                y = (monitor.height - scaledHeight) / 2 + offsetY;
                break;

            case 'right':
                x = monitor.width - scaledWidth - marginX;
                y = (monitor.height - scaledHeight) / 2 + offsetY;
                break;

            case 'bottom-left':
                x = marginX;
                y = monitor.height - scaledHeight - marginY;
                break;

            case 'bottom':
                x = (monitor.width - scaledWidth) / 2 + offsetX;
                y = monitor.height - scaledHeight - marginY;
                break;

            case 'bottom-right':
                x = monitor.width - scaledWidth - marginX;
                y = monitor.height - scaledHeight - marginY;
                break;

            default:
                x = (monitor.width - scaledWidth) / 2 + offsetX;
                y = (monitor.height - scaledHeight) / 2 + offsetY;
                break;
        }

        if (![x, y, scaledWidth, scaledHeight].every(Number.isFinite))
            return;

        clock.set_position(Math.round(x), Math.round(y));

    }
}
