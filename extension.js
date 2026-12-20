import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { PART_COLORS } from './src/clock-parts.js';
import { DEFAULTS } from './src/config.js';
import { WallpaperColorAnalyzer } from './src/core/color-analyzer.js';
import { HidamariMonitor } from './src/core/hidamari-monitor.js';
import { WallpaperMonitor } from './src/core/wallpaper-monitor.js';
import { ClockWidget } from './src/ui/clock-widget.js';

export default class RainClockExtension extends Extension {
    enable() {
        this._settings = this.getSettings();

        this._colorRevision = 0;
        this._colorPending = null;
        this._colorUpdateTimeoutId = null;

        this._stylesheetFile = this.dir.get_child('stylesheet.css');
        this._loadStylesheet();

        this._colorAnalyzer = new WallpaperColorAnalyzer(this._settings);

        const schedule = () => this._scheduleWallpaperColorUpdate();
        this._wallpaperMonitor = new WallpaperMonitor(DEFAULTS.wallpaper.analysisSize, schedule);
        this._hidamari = new HidamariMonitor(schedule);

        this._clock = new ClockWidget(this._settings, DEFAULTS, container => {
            container.opacity = 0;

            this._fadeInTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
                if (container)
                    container.opacity = 255;

                this._fadeInTimeoutId = null;
                return GLib.SOURCE_REMOVE;
            });
        }, schedule, desktops => this._hidamari.sync(desktops));

        this._clock.create(this._initialTextColor());

        this._settingsChangedId = this._settings.connect('changed', (_settings, key) => {
            this._onSettingsChanged(key);
        });

        this._monitorsChangedId = Main.layoutManager.connect('monitors-changed', () => {
            this._clock.refreshMonitors();
        });

        this._clockTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (!this._clock)
                return GLib.SOURCE_REMOVE;

            this._clock.update(false);
            if (!this._colorUpdateTimeoutId && this._colorPending === null &&
                this._hidamari.needsUpdate && this._settings.get_boolean('auto-color')) {
                this._updateWallpaperColor(this._colorRevision, true)
                    .catch(error => console.error(error));
            }

            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        if (this._colorUpdateTimeoutId) {
            GLib.source_remove(this._colorUpdateTimeoutId);
            this._colorUpdateTimeoutId = null;
        }

        if (this._fadeInTimeoutId) {
            GLib.source_remove(this._fadeInTimeoutId);
            this._fadeInTimeoutId = null;
        }

        if (this._clockTimerId) {
            GLib.source_remove(this._clockTimerId);
            this._clockTimerId = null;
        }

        if (this._settingsChangedId) {
            this._settings.disconnect(this._settingsChangedId);
            this._settingsChangedId = null;
        }

        if (this._monitorsChangedId) {
            Main.layoutManager.disconnect(this._monitorsChangedId);
            this._monitorsChangedId = null;
        }

        this._hidamari?.destroy();
        this._hidamari = null;
        this._colorPending = null;
        this._wallpaperMonitor?.destroy();
        this._wallpaperMonitor = null;

        this._clock?.destroy();
        this._clock = null;

        this._unloadStylesheet();

        this._colorAnalyzer = null;
        this._settings = null;
    }

    _initialTextColor() {
        if (!this._settings.get_boolean('auto-color')) {
            const fixed = this._settings.get_string('fixed-text-color');
            if (/^#[0-9a-f]{6}$/i.test(fixed))
                return fixed;
        }

        return this._settings.get_string('mid-text-color');
    }

    _onSettingsChanged(key) {
        if (Object.hasOwn(PART_COLORS, key)) {
            this._clock?.update();
            return;
        }

        if (key === 'style' || key === 'clock-scale') {
            this._clock?.setStyle(this._settings.get_string('style'));

            return;
        }

        if (
            key === 'auto-color' ||
            (key === 'fixed-text-color' && !this._settings.get_boolean('auto-color')) ||
            key === 'center-region-size' ||
            key === 'dark-threshold' ||
            key === 'light-threshold' ||
            key === 'dark-text-color' ||
            key === 'mid-text-color' ||
            key === 'light-text-color'
        ) {
            this._scheduleWallpaperColorUpdate();
        }

        if (
            key === 'position' ||
            key === 'margin-x' ||
            key === 'margin-y' ||
            key === 'offset-x' ||
            key === 'offset-y'
        ) {
            this._clock?.reposition();
        }

        if (
            key === 'use-24h' ||
            key === 'date-format'
        ) {
            this._clock?.update();
            this._clock?.reposition();
        }
    }

    _scheduleWallpaperColorUpdate(delay = 250) {
        if (!this._clock || !this._colorAnalyzer)
            return;

        const revision = ++this._colorRevision;
        if (this._colorUpdateTimeoutId)
            GLib.source_remove(this._colorUpdateTimeoutId);

        this._colorUpdateTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            delay,
            () => {
                this._colorUpdateTimeoutId = null;

                this._updateWallpaperColor(revision).catch(error => console.error(error));
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    async _updateWallpaperColor(revision, videoOnly = false) {
        const clock = this._clock;
        const regions = clock.colorRegions;
        if (!this._settings.get_boolean('auto-color')) {
            this._wallpaperMonitor.clear();
            this._hidamari.reset();
            const color = this._initialTextColor();
            for (const widget of regions)
                clock.setColor(widget, color);
            return;
        }

        const desktop = { width: global.stage.width, height: global.stage.height };
        const analyzer = this._colorAnalyzer;
        const current = () => clock === this._clock && revision === this._colorRevision;
        this._colorPending = revision;
        try {
            for (const widget of regions) {
                const { clock: actor, monitor, textColor } = widget;
                const video = this._hidamari.find(actor, monitor, analyzer.padding, videoOnly);
                let color;
                if (video) {
                    const luminance = await this._hidamari.sample(video);
                    if (!current())
                        return;
                    color = analyzer.colorFor(luminance, videoOnly ? textColor : null);
                }

                if (!color && !videoOnly) {
                    const background = await this._wallpaperMonitor.getBackground();
                    if (!current())
                        return;
                    if (background && widget.clock === actor)
                        color = analyzer.getTextColor(background, actor, monitor, desktop);
                }

                if (widget.clock === actor)
                    clock.setColor(widget, color);
            }
        } finally {
            if (clock === this._clock && this._colorPending === revision)
                this._colorPending = null;
        }
    }

    _loadStylesheet() {
        try {
            const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
            theme.load_stylesheet(this._stylesheetFile);
        } catch (error) {
            log(`[RainClock] stylesheet load failed: ${error.message}`);
        }
    }

    _unloadStylesheet() {
        try {
            const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
            theme.unload_stylesheet(this._stylesheetFile);
        } catch {
            // Ignore stylesheet unload failures.
        }
    }
}
