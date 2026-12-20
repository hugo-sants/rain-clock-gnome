import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { DEFAULTS } from './src/config.js';
import { WallpaperColorAnalyzer } from './src/core/color-analyzer.js';
import { WallpaperMonitor } from './src/core/wallpaper-monitor.js';
import { ClockWidget } from './src/ui/clock-widget.js';

export default class RainClockExtension extends Extension {
    enable() {
        this._settings = this.getSettings();

        this._colorRevision = 0;
        this._colorUpdateTimeoutId = null;

        this._stylesheetFile = this.dir.get_child('stylesheet.css');
        this._loadStylesheet();

        this._colorAnalyzer = new WallpaperColorAnalyzer(this._settings);

        this._wallpaperMonitor = new WallpaperMonitor(DEFAULTS.wallpaper.analysisSize, () => {
            this._scheduleWallpaperColorUpdate();
        });

        this._clock = new ClockWidget(this._settings, DEFAULTS, container => {
            container.opacity = 0;

            this._fadeInTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
                if (container)
                    container.opacity = 255;

                this._fadeInTimeoutId = null;
                return GLib.SOURCE_REMOVE;
            });
        }, () => this._scheduleWallpaperColorUpdate());

        this._clock.create(this._settings.get_string('mid-text-color'));

        this._settingsChangedId = this._settings.connect('changed', (_settings, key) => {
            this._onSettingsChanged(key);
        });

        this._monitorsChangedId = Main.layoutManager.connect('monitors-changed', () => {
            this._clock.refreshMonitors();
        });

        this._clockTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (!this._clock)
                return GLib.SOURCE_REMOVE;

            this._clock.update();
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

        this._wallpaperMonitor?.destroy();
        this._wallpaperMonitor = null;

        this._clock?.destroy();
        this._clock = null;

        this._unloadStylesheet();

        this._colorAnalyzer = null;
        this._settings = null;
    }

    _onSettingsChanged(key) {
        if (key === 'style' || key === 'clock-scale') {
            this._clock?.setStyle(this._settings.get_string('style'));

            return;
        }

        if (
            key === 'auto-color' ||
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

    async _updateWallpaperColor(revision) {
        const clock = this._clock;
        if (!this._settings.get_boolean('auto-color')) {
            this._wallpaperMonitor.clear();
            const color = this._settings.get_string('mid-text-color');
            clock.updateColors(() => color);
            return;
        }

        const background = await this._wallpaperMonitor.getBackground();
        if (clock !== this._clock || revision !== this._colorRevision || !background)
            return;

        const desktop = { width: global.stage.width, height: global.stage.height };
        clock.updateColors((actor, monitor) =>
            this._colorAnalyzer.getTextColor(background, actor, monitor, desktop));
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
