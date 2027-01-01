# Avantik

**English** · [Português](README.pt-BR.md)

**The open-source video editor where humans and AI edit together.**

Avantik is an open-source editor for **Mac, Windows and Linux**, for people who want CapCut's speed with After Effects-style animation, without subscriptions, locked project files or telemetry.

Cut a reel in minutes. Then go deeper: keyframes, parenting, nulls, 3D, masks, motion blur, nested timelines, effect layers, color grading with LUTs. It's all on one timeline, with no round-tripping between apps.

![Avantik editing a launch video: media on the left, preview in the middle, clip settings on the right and the timeline below](docs/images/editor.jpg)

## Two editors, one timeline

Any AI agent that speaks MCP, such as Claude, can work inside your open project, through Avantik's built-in MCP server. Select a title, say "make it spin in faster", and watch it change live. It can cut across every track at once, change speed, animate, cut out the person, draw free shapes and masks, transcribe captions locally, import, save and export, and look at real frames to check its own work. Every AI edit shares your undo history: ⌘Z / Ctrl+Z takes it back.

Don't like AI? Cool. The connection is off until you turn it on, and Avantik is a complete editor on its own. The AI is the co-editor; you're the director.

## Install

### macOS

**You need:** a Mac with Apple Silicon (M1 or later) and **macOS 27.2 or later**. Intel Macs are not supported. The app takes about 310 MB, plus 550 MB if you use Whisper captions.

1. Download the `.dmg` installer from the [latest release](https://github.com/adelthehuman/avantik/releases/latest).
2. Open it and drag **Avantik** to the **Applications** folder.
3. Open Avantik. The first time, macOS blocks it, because this is a free app without a paid Apple certificate. Click **Done**.
4. Go to **System Settings › Privacy & Security**, scroll down to the message about Avantik and click **Open Anyway**.

You do steps 3 and 4 once for each version you download. FFmpeg and the Whisper engine come inside the app, so there is nothing else to install. The first time you make captions, the app downloads the speech model.

**To update**, download the new version and replace the app in Applications. There are no automatic updates. Your settings, presets and favorites stay in `~/Library/Application Support/Avantik`, and your projects stay where you saved them.

**To uninstall**, drag Avantik to the Trash. To also remove its settings, caches, presets, favorites and the Whisper model, delete that same folder.

### Windows

**You need:** Windows 10 or 11 (64-bit) and [FFmpeg](https://ffmpeg.org) installed on `PATH` (for example `winget install Gyan.FFmpeg` or `choco install ffmpeg`).

1. Download the `-win-x64.zip` package from the [latest release](https://github.com/adelthehuman/avantik/releases/latest).
2. Extract the **Avantik** folder anywhere you like and open **Avantik.exe**.
3. If Windows SmartScreen warns about an unsigned app, click **More info › Run anyway**.

Hardware encoding (AMD AMF, NVIDIA NVENC, Intel QSV, MediaFoundation) and DirectML GPU acceleration for offline AI tools are detected automatically, with CPU fallback. Local AI models (RobustVideoMatting for person cutout, HTDemucs for voice isolation, YuNet + VitTrack for face/object tracking, RIFE 4.9 for optical flow) and Whisper (Vulkan/CPU) download once on first use and then run 100% offline. Settings and models stay in `%APPDATA%\Avantik`.

### Linux

**You need:** 64-bit Linux (x86_64 or arm64), [FFmpeg](https://ffmpeg.org) installed on `PATH` (for example `sudo apt install ffmpeg`), and `cmake` + `build-essential` if you build Whisper captions locally.

Download the `.deb` or `.AppImage` from the [latest release](https://github.com/adelthehuman/avantik/releases/latest):

- **Debian / Ubuntu (`.deb`):** `sudo apt install ./avantik_*_amd64.deb` (registers the desktop launcher, `.avntk` file association, and Chromium sandbox).
- **Universal (`AppImage`):** `chmod +x Avantik-*-linux-x86_64.AppImage && ./Avantik-*-linux-x86_64.AppImage`.

Hardware encoding (NVIDIA NVENC, VAAPI, Intel QSV) and offline ONNX AI models (person cutout, voice isolation, face/object tracking, RIFE optical flow — CUDA when available, with CPU fallback) work out of the box. Settings and models stay in `~/.config/Avantik`.

## Features

**Vertical projects put the preview at the side**, at full height:

![A 9:16 reel open in Avantik, with the preview at the side](docs/images/vertical.jpg)

| Color wheels, LUTs and presets | Cover editor |
| --- | --- |
| ![The Color panel, with Lift, Gamma and Gain wheels](docs/images/color.jpg) | ![The cover editor, with ready-made text styles](docs/images/cover.jpg) |

<sub>Footage in the screenshots: NASA.</sub>

**Timeline**
- Multi-track editing with snapping, ripple delete, blade, slip, slide and roll, and up to 200 undo steps
- Linked tracks, markers, and nested timelines you can save as presets
- Speed from 0.25x to 4x, speed ramps, reverse, freeze frames and optical flow
- Split view, with 2 to 9 videos or photos side by side
- Multicam with up to 9 cameras, lined up by their sound
- Stabilization, and **Lock on** to keep a face or an object in place
- Scene detection, beat detection, and cuts that follow the music
- Voiceover recording
- Any aspect ratio and resolution, up to 4K and beyond. Changing the resolution keeps the picture the same
- Safe zones for Reels, TikTok and Shorts
- CapCut-style shortcuts that you can change

**Media**
- A media window with folders, search, favorites and recent files
- Quick skimming on 4K footage, and a preview at full, 1/2 or 1/4 size that never changes the export

**Animation and graphics**
- Keyframes, a graph editor, animation presets, procedural animation and expressions
- Parenting, nulls, 3D with real extrusion, motion blur, and animation on twos
- Shapes, a pen tool, a repeater, SVG import, and text on a path
- Any installed, imported or Google font, with letter-by-letter and word-by-word animation
- Masks, track mattes, corner pin, blend modes and effect layers
- 18 transitions, counters, timers, color bars and TV static
- Versions in bulk from a CSV spreadsheet

**Picture**
- Color wheels, `.cube` LUTs, a color checker, real-time HDR conversion and live video scopes
- 70+ effects, including 8, 16 and 35 mm film, halation, glitch, halftone and mosaic
- Person cutout, chroma key, and face and object tracking
- 2x and 4x upscale
- A cover editor, and a detachable preview for a second monitor

**Sound**
- Voice isolation, or removing the voice and keeping the rest
- EQ, compressor, reverb, distortion, and volume keyframes
- Loudness normalization, and a master limiter for the whole mix
- Sync clips by their sound
- A library of free CC0 sound effects

**Captions**
- Whisper captions, made on your computer
- Edit by transcript: delete words to cut the video, and find pauses and repeated words
- Caption styles with text backgrounds and word-by-word highlights
- Import `.srt` and `.vtt`, export `.srt` and `.txt`

**The app**
- AI agent connection (MCP), off until you turn it on
- Fast, parallel, hardware-encoded export
- Autosave, version history and crash recovery
- Brand kits with colors, fonts, caption style, logo and outro
- `.avntk` packages that carry a project with all its media
- Nine color schemes, in English or Brazilian Portuguese

Every feature is explained in the [manual](docs/MANUAL.md) (in Portuguese).

## Works offline

Avantik is a complete editor with no internet, no account and no AI service. Your footage is processed on your own computer, and nothing is uploaded:

- **Editing and export**: the timeline, animation, effects, color, sound and rendering
- **Face and object tracking**: a mask follows the target, to blur a face or highlight an object
- **Audio sync and transcript editing**: line clips up by their sound, and cut pauses from the text
- **Voice cleaning**: isolate the voice from noise, music and room sound, or remove the voice and keep the rest
- **Person cutout**: separate people from the background on video and photos, with no green screen
- **Captions**: Whisper transcribes speech on your computer, after a one-time download
- **HDR conversion and LUTs**: in real time, on the graphics chip
- **Your library**: projects, presets, favorites, saved offline sound effects, autosave and crash recovery are files on your disk

These need the internet:

- **The first use of Whisper captions** (and of the local AI models), to download the models once
- **Online sound effects search** in the Sounds panel (Wikimedia Commons, Internet Archive, optional Freesound). Built-in starter sounds and anything you save offline work with no internet
- **Google Fonts**, when a project uses one. Fonts installed on your computer or imported from a file work offline. The app also asks Google Fonts for its own interface font when it opens, and uses a system font if it can't get it
- **The AI agent connection**, which is optional and off by default
- **Reporting an error**, which opens a GitHub page in your browser, only when you ask

## Supported formats

### Import

| Type | File extensions |
| --- | --- |
| Video | `.mp4` `.mov` `.m4v` `.mkv` `.webm` `.avi` `.divx` `.wmv` `.asf` `.mts` `.m2ts` `.ts` `.mpg` `.mpeg` `.vob` `.mxf` `.3gp` `.3g2` `.f4v` `.dv` `.rm` `.rmvb` `.y4m` |
| Audio | `.mp3` `.wav` `.m4a` `.m4b` `.aac` `.flac` `.ogg` `.oga` `.opus` `.aif` `.aiff` `.aifc` `.caf` `.wma` `.ac3` `.eac3` `.dts` `.mka` |
| Image | `.png` `.jpg` `.jpeg` `.webp` `.avif` `.heic` `.gif` (first frame only) `.svg` `.bmp` `.tif` `.tiff` `.psd` `.jp2` `.tga` `.exr` |
| Other | Fonts: `.ttf` `.otf` `.woff` `.woff2` · LUTs: `.cube` · Spreadsheets: `.csv` |

Every video, audio and image format in this table was tested by exporting a sample file with the app's own FFmpeg. Video codecs tested: H.264, H.265, ProRes, DNxHR, AV1, VP8, VP9, MPEG-2, MPEG-4, DV, Motion JPEG, WMV and RealVideo.

The app also accepts these, with limits:
- **`.flv`**: works or not depending on how the file was encoded.
- **Raw streams (`.h264` `.264` `.hevc` `.265`)**: accepted for the preview, but they do not export. Put them in an `.mp4` first.
- **Camera RAW (`.dng` `.cr2` `.cr3` `.nef` `.arw` `.raf` `.orf` `.rw2`)**: converted by macOS, so it depends on your camera model.
- **`.heif` `.ogv` `.amr` `.ape`**: accepted, but not part of the tests above.

### Export

| Format | File | Sound | Good for |
| --- | --- | --- | --- |
| H.264 | `.mp4` | AAC | Opens anywhere |
| H.265 (HEVC) | `.mp4` | AAC | Smaller files |
| ProRes 422 | `.mov` | Uncompressed PCM | Further editing |
| ProRes 4444 | `.mov` | Uncompressed PCM | Transparent background |

- **Resolution:** same as the project, 480p, 720p, 1080p, 1440p or 4K
- **Frame rate:** same as the project, 24, 25, 30, 50 or 60 fps
- **Quality:** Low, Medium, High or Maximum. ProRes 422 goes out as LT, Standard or HQ; ProRes 4444 has a single quality
- **Color:** standard dynamic range (Rec. 709). HDR footage is converted
- **Versions:** one video for each spreadsheet row
- **Captions:** `.srt` or `.txt`

## Your files are yours

Avantik is free software and projects are open JSON. No account, no telemetry, no update that can lock you out of your own work. If you connect an AI agent, what it reads from your project, frames and captions included, goes to the AI service you use with it.

## Build it

### macOS

You need a Mac with Apple Silicon and macOS 27.2 or later, [Node.js](https://nodejs.org) and the Xcode command line tools. To only use the app, see [Install](#install).

```bash
npm install
brew install libvpx opus dav1d cmake
ffmpeg/build.sh    # builds the FFmpeg that ships inside the app (about a minute)
whisper/build.sh   # builds the Whisper engine for captions
npm run app        # creates Avantik.app in this folder
npm run dmg        # optional: also makes the installer, in out/
```

### Windows

You need Windows 10/11 (64-bit), [Node.js](https://nodejs.org), and FFmpeg on `PATH`.

```powershell
npm install
npm run app:win    # creates out/Avantik-win/Avantik.exe
npm run zip:win    # creates the distributable archive in out/
```

### Linux

You need 64-bit Linux, [Node.js](https://nodejs.org) 22+, `ffmpeg`, `zip`, `unzip`, and optionally `cmake` + `build-essential` (for Whisper captions).

```bash
npm install
npm start              # run in development
npm run app:linux      # creates out/Avantik-linux/avantik
npm run deb:linux      # creates out/avantik_<version>_amd64.deb
npm run appimage:linux # creates out/Avantik-<version>-linux-x86_64.AppImage
npm run pkg:linux      # builds both .deb and AppImage
```

GitHub also builds the Windows and Linux packages on every change to `main`: open the latest run in [Actions](https://github.com/adelthehuman/avantik/actions/workflows/build.yml) and download the packages at the bottom of the page (you need to be signed in to GitHub). These are test builds. When a version is published, GitHub adds its Windows and Linux packages to [Releases](https://github.com/adelthehuman/avantik/releases).

To connect an AI agent, open **File › Claude Connection…** and turn it on. For Claude Code, copy the command it shows. For other MCP agents, use the `mcpServers` settings shown there for Claude Desktop, in the place your agent keeps its own.

## Local Whisper captions

Click **Generate captions**, or choose **File › Generate Captions…**, to transcribe a video clip on the timeline. Avantik groups Whisper's word timings into short phrases and adds one editable text clip per phrase on a caption track, following the clip's in-point and speed. Whisper listens to the isolated voice, so background noise gets in the way less; the sound of your project does not change. The **Captions** list, on the left bar, shows them in timeline order to edit, split or delete. The same window copies them as plain text or saves them as `.srt` or `.txt`.

On first use, Avantik downloads the multilingual `large-v3-turbo-q5_0` model (about 550 MB) and checks its hash. On macOS, [whisper.cpp](https://github.com/ggml-org/whisper.cpp) v1.9.6 with Metal ships inside the app (or builds on first use if compiled without `whisper/build.sh`, requiring Git and Xcode command line tools); on Windows, the prebuilt Vulkan/CPU engine downloads once alongside the model; on Linux, `whisper.cpp` builds automatically with CMake (CUDA/Vulkan when available, otherwise CPU). Everything stays in `~/Library/Application Support/Avantik/Whisper` (macOS), `%APPDATA%\Avantik\Whisper` (Windows) or `~/.config/Avantik/Whisper` (Linux), and the audio never leaves your computer. Word timing comes from whisper.cpp's DTW alignment, which stays steady over background music. Review the captions before delivery: the model can still mishear a word.

## License

Copyright © 2026 Adel The Human. Avantik is free software under the [GNU General Public License v3.0](LICENSE): you can use, study, change and share it, and versions you distribute must stay under the same license, with their source code. The FFmpeg that ships inside the app is a separate program under the LGPL.

## Support

Found a bug or missing something? [Open an issue](https://github.com/adelthehuman/avantik/issues). Inside the app, an error window can prepare the report for you. What changed in each version is in [Releases](https://github.com/adelthehuman/avantik/releases).
