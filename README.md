<div align="center">

<img src="https://raw.githubusercontent.com/Mnemosyne-OS/Mnemosyne-Neural-OS/main/assets/banner-mnemosyne-os.png" width="100%" alt="Mnemosyne OS — Your memory. Your machine. Your rules." />

🌐 [**mnemosyne-os.io**](https://mnemosyne-os.io) — the product&ensp;·&ensp;[**mnemosyne-os.com**](https://mnemosyne-os.com) — for organizations&ensp;·&ensp;📖 [**docs.mnemosyne-os.io**](https://docs.mnemosyne-os.io) — the documentation

</div>

# Vector Studio

Redraw any raster image into editable SVG code locally on your computer.

Vector Studio is a cartridge for [Mnemosyne OS](https://github.com/Mnemosyne-OS).

- **Image to SVG.** Drop a PNG, JPG, WebP, BMP or GIF image such as a diagram,
  logo, floor plan or photo. The local model traces it into clean SVG paths.
- **Live tracing.** Watch the SVG preview and source code stream in real time.
  Pick a detail budget (2k, 6k, 16k or 30k tokens), or stop early and keep the
  traced paths so far.
- **Preview and code.** Switch between the rendered SVG (with an optional
  checkerboard background) and the raw XML code.
- **Export 2D and 3D.** Copy the SVG markup, download a `.svg` file, or extrude
  the vector shapes into a 3D `.glb` file directly in the window.
- **Local memory control.** Unload the model from VRAM with one click when you
  finish.

Everything runs locally on your machine.

## Requirements

Vector Studio requires Mnemosyne OS 3.0.0 or newer with the Unlimited-SVG
engine installed from **Settings > Images > Tools**.

An NVIDIA GPU with 12 GB VRAM is recommended (4-bit quantization is supported).
An experimental CPU mode is available in the same settings panel.

## Build

The source is here to read and change. The cartridge is developed inside the
Mnemosyne OS workspace, so `dist/` is committed and installing it builds
directly from the repository archive.

## Credits

- **baidu/Unlimited-SVG** (MIT License) for local image-to-SVG generation.
- **Three.js** (MIT License) for 3D GLB extrusion.

## License

MIT (`LICENSE`).

## Where Mnemosyne OS lives

This cartridge runs inside **Mnemosyne OS**, the sovereign, local-first memory operating system published by XPACEGEMS LLC. Its official addresses:

- Product site: <https://mnemosyne-os.io>
- Organizations: <https://mnemosyne-os.com>
- Documentation: <https://docs.mnemosyne-os.io>
- Host source: <https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS>
- Packages: the npm scope `@mnemosyne_os`

---

<sub>**[Mnemosyne OS](https://mnemosyne-os.io)** — the sovereign, local-first memory OS this cartridge runs in.
Get it at [mnemosyne-os.io/download](https://mnemosyne-os.io/download), install cartridges from the built-in MnemoHub store, or [build your own](https://mnemosyne-os.io/dev).</sub>
