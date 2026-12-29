# Rain Clock GNOME

Configurable GNOME Shell clock focused on desktop-oriented layouts, multiple visual styles, multi-monitor support, and wallpaper-aware text colors.

## Styles

![Mond](assets/rain-clock-mond.png)
![Summit](assets/rain-clock-summit.png)
![Meenimal](assets/rain-clock-meenimal.png)

## Features

- 3×3 grid positioning on the desktop
- Visual style selection
- Configurable horizontal and vertical margins
- Multi-monitor support
- 12-hour and 24-hour time formats
- Text and numeric date formats
- Automatic text color for static wallpapers and videos from HyprQuickPaper or Hidamari
- Independent colors for the weekday, day, month, year, hour and minute

## Installation

### From source

```bash
git clone https://github.com/hugo-sants/rain-clock-gnome.git
cd rain-clock-gnome
```

Install the extension and its bundled fonts:

```bash
make install
```

Install or update the fonts separately with:

```bash
make fonts-install
```

Enable it:

```bash
gnome-extensions enable rainclock@hugo-sants.github.com
```

Open the preferences:

```bash
gnome-extensions prefs rainclock@hugo-sants.github.com
```

## Configuration

Open the preferences through the Extensions application or:

```bash
gnome-extensions prefs rainclock@hugo-sants.github.com
```

### Individual colors

In **Appearance → Individual colors**, turn on a part and select its color.
Turn it off to follow the clock color again. Fixed colors apply to every style
and monitor. Separators, AM/PM and decorations keep the clock color.

The year color applies to Mond and to numeric dates in Summit. Other date
formats keep their existing layout.

### Automatic text color

In **Appearance → Automatic color**, turn off **Automatic text color** to
choose a **Fixed text color**. Rain Clock remembers this color separately
from the automatic palette. Individual colors take priority in both modes.

With automatic color enabled, Rain Clock samples the area behind each clock
independently on each monitor.
Moving the clock updates its color 250 ms after the last adjustment.
Under **General**, adjust **Extra area around the clock** to expand the sample
on all sides and **Luminance threshold** to set the two brightness limits.

Rain Clock supports Hidamari and the native player in the Rust version of
HyprQuickPaper GNOME. For HyprQuickPaper, Mutter composites the region behind
the clock from the player window, including its direct Wayland video surface.
The same sampling works with the GTK renderer. Preview windows are ignored.

Rain Clock reduces the video sample to 32 × 32 pixels on the GPU before reading
it about once per second, less often when the image stays still. The sample
stays in memory and excludes the clock and other windows. Videos use the same
palette and brightness thresholds as static wallpapers. If the video texture
is unavailable, Rain Clock uses the GNOME background.

## Credits

- Visual references: Mond and Summit Rainmeter skins
- Inspiration: [KDE Modern Clock](https://github.com/Prayag2/kde_modernclock) by Prayag2
- Fonts:
  - Anurati — Emmeran Richard
  - Poppins — Indian Type Foundry
  - Electroharmonix
  - Outfit
  - Google Sans
  - Gilroy Bold
  - Gilroy SemiBold

## License

Rain Clock is licensed under the GNU General Public License, version 3 or later.

See [LICENSE](LICENSE).