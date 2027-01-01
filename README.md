# Avantik

**English** · [Português](README.pt-BR.md)

**The open-source video editor where humans and AI edit together.**

Avantik is an open-source editor for **Mac, Windows and Linux**, for people who want CapCut's speed with After Effects-style animation, without subscriptions, locked project files or telemetry.

> **Avantik is in beta.** It works, but expect rough edges, and things may still change between versions. Keep a copy of important projects, and [report what breaks](https://github.com/adelthehuman/avantik/issues).

Cut a reel in minutes. Then go deeper: keyframes, parenting, nulls, 3D, masks, motion blur, nested timelines, effect layers, color grading with LUTs. It's all on one timeline, with no round-tripping between apps.

## Two editors, one timeline

Claude can work inside your open project, through Avantik's built-in MCP server. Select a title, say "make it spin in faster", and watch it change live. It can cut across every track at once, change speed, animate, cut out the person, draw free shapes and masks, transcribe captions locally, import, save and export, and look at real frames to check its own work. Every AI edit shares your undo history: ⌘Z / Ctrl+Z takes it back.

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

## What it does today

**Timeline**
- Multi-track timeline with split, snapping and up to 200 steps of undo
- Tracks you can name, reorder, hide, mute, solo and lock, at three heights, showing thumbnails, waveforms or both. Three video and three audio tracks are always there; extra tracks left empty go away on their own
- Ripple delete closes the gap, and dragging a box selects many clips
- Q trims the start of a clip and W trims the end, and the gap stays. On the first video track, Q also deletes clips on other tracks that start in the part you removed
- A blade tool that splits only the clip you click, ⇧ click with the blade to split every track at the clicked position, and ⇧C to split every track at the playhead
- Two duplicate modes: forward on the same track (⌘D) or on another layer at the same timestamp (⇧⌘D), plus Z to detach or restore a video's audio without deleting extracted clips
- **Link** makes other tracks follow the first video track, and **No gaps** keeps that track packed. Dropping, dragging from another track, or duplicating forward on V1 pushes clips ahead cleanly
- Clip speed from 0.25x to 4x with optional offline **Optical flow (0.5x)** (Apple Vision on Mac, RIFE 4.9 ONNX on Windows and Linux — synthesizing 2× smooth intermediate frames for both preview and export), **Freeze frame / Extend frame**, **Reverse** video & audio, plus curved **Speed ramps** (0.1x–10x) with presets, draggable Bézier handles, automatic duration matching, and frame-accurate preview and export (with pitch-preserved or varispeed audio)
- **Markers** with names and colors that clips snap to, and an in/out range to export only part of the timeline
- **Slip, slide and roll** tools, to refine a cut without moving the rest
- **Stabilization** for shaky handheld footage, with a tripod mode, computed on your own computer
- **Lock on**: draw a box around a face or an object and it stays pinned in one spot while the world moves around it
- **Color checker**: line up a grid with a chart filmed in the scene (ColorChecker Classic, Passport and Digital SG, SpyderCheckr 24, 48 and Photo, the unbranded card numbered 001 to 024, or a gray card) and the footage colors are corrected with one click, before the creative grade and with a strength slider
- **Motion path**: see the route of an animated clip on the preview and drag its keyframes
- **Split view**: 2 to 9 videos and photos side by side in one clip. Drop media into the cells, drag the lines to resize, reframe and zoom inside each cell, choose where each video starts, and animate all of it
- **Multicam**: line up to 9 cameras by their sound, from the timeline or straight from the media pool (several takes make several multicams), then cut between them by clicking or with the number keys, even during playback
- **Voiceover recording** at the playhead, with a countdown
- **Scene detection**, on your computer: split a finished video at its hard cuts
- Transitions shown over the cut on the timeline, with edges you drag to change their length
- **Beat detection**, on your computer: cuts snap to the music, and **Cut to the beat** lines up a whole selection of photos and videos
- Nested timelines, up to 3 levels deep, that you can save as reusable presets
- Keyboard shortcuts that feel familiar if you come from CapCut, plus copy and paste for clips and for their look
- Editing shortcuts can be changed in Settings. J, K and L play and step, ↑ and ↓ jump between cuts, and sound can play while you scrub
- **Safe zones** on the preview for Reels, TikTok and Shorts, with a warning when a text falls under the app's buttons
- Full-screen preview, and a preview you can keep on top or at the side
- Horizontal, vertical, square, 4:5 and 4K projects, or any custom ratio or size, matching the aspect ratio of the first media dropped onto an empty timeline and switching automatically between top and side preview when orientation changes

**Media**
- A media window with folders, sorting, search, and a thumbnail or list view. Click a file to watch it in the main preview, with sound. Drop it on a clip of the same kind to replace that clip's media, or extract the current playhead frame straight to the media pool as PNG
- Favorite and recent media that follow you across projects, with one search for everything
- Select many files at once, drop files straight from Finder or Explorer, and optionally keep imported media inside the project folder
- Original files play in real time when your system can decode them, and lighter copies are made in the background when it can't

**Animation and graphics**
- Keyframes, animation presets, **Procedural animation** (stackable parametric behaviors like Float, Orbit, Pendulum, Bounce, Spin, Pulse, Wiggle, Blink and Scroll, plus safe per-property math expressions), parenting (a clip can follow another one), nulls and 3D with camera and real WebGL2 3D extrusion & bevels (text, shapes, media — with one-click Match fill color)
- A graph editor for keyframe curves, with custom Bézier easing
- Animated number counters on text, and shake on any clip or as an effect layer
- **Animation fps** per clip, nest or effect layer: animate on twos (15 fps motion in a 30 fps project) while cuts, sound and footage stay at full rate
- **Timer**: a clock you style like any text. It counts real seconds, up or down, from zero or from any time, with or without milliseconds
- **Color bars and 1 kHz tone** (SMPTE HD, SMPTE, EBU 75%, full field) and **TV static** with white noise, in one click
- Shapes with a configurable **Repeater** (offset, rotation, scale, opacity falloff, Behind / In front order), a pen tool, SVG import, and text in any font installed on your computer, imported from a file or from Google Fonts — with **Text on custom path** (arc, circle, wave, or editable Bézier curves with keyframeable offset), letter/word in & out animations, continuous loops, and per-word timing animations (synced to Whisper captions or clip duration) with presets
- Solid or gradient fills with two or three colors, outlines, shadows, line height, and custom CSS for a clip or the whole project
- Masks, **Track mattes** (by video track: Alpha, Alpha Inverted, Luma, Luma Inverted), keyframeable **Corner pin** with interactive 4-corner stage handles, motion blur, blend modes and effect layers (generated displacement-map effects: Turbulent displace, Ripple / Heat haze, Bulge / Fisheye, Swirl / Vortex, Glitch tear; halftone with luma-sized dots, luminance flicker, sharpen, posterize, sepia, invert, scanlines, cinema bars, RGB split, glow, grain, vignette, and presets like VHS, Dreamy, Film noir and Cyberpunk), with animated masks on the layers too
- 18 transitions across a cut with automatic motion blur: cross dissolve, slides, whip pans, zoom in/out, spins, blur dissolve, dip to black, flash white, wipes, circle reveal and glitch — plus automatic segment playback preview whenever you pick an animation or transition (returns the playhead to its resting spot; press Space or click away to stop)
- CSV-driven versions, like data-driven After Effects templates

**Picture**
- Crop, horizontal and vertical flip, rounded corners and **outline stroke around media clips**, offline **2× / 4× native Upscale** (Lanczos + adaptive detail sharpening), GPU chroma key (green/blue screen or any color with spill suppression), and person cutout on video and photos (on-device: Apple Vision on Mac, local ONNX on Windows and Linux)
- Offline face and object tracking: a mask or a whole clip (text, image, shape) follows, so you can blur or pixelate a face that moves, or pin a label to it
- **Fit and blur**: show the whole video or photo over an enlarged, blurred copy of itself, to fill the frame
- **Mosaic** effect with adjustable, keyframeable squares, to hide a face or a license plate
- **8 mm, 16 mm and 35 mm film** looks: grain sized to each format that reacts to the picture and changes on every frame, plus adjustable frame wobble and light flicker
- **70+ effect-layer presets in categories** (color, film, light, duotone, art, glitch, distortion, motion), with tone maps, outlines, light leaks and directional blur
- **Look and Color presets** on any clip, adjustable afterwards
- **Cover editor**: a workspace of its own, with the preview as the canvas. Start from a frame or a photo, add text, photos, shapes and effects, save it as an image, and optionally show it on frame 1
- **Detachable preview** for a second monitor, with handles, masks and shortcuts working there
- **Halation** effect: the red-orange glow film leaves around bright lights, with strength, size, threshold and warmth
- Clip settings grouped by task (Text, Layout, Animate, Mask, Look, Color, Speed, Audio) in one column of icons, with a dot on the ones in use
- Dedicated Color panel with Lift/Gamma/Gain color wheels (videos, photos, and adjustment layers), `.cube` LUTs, HDR footage (HLG/PQ) converted to standard color in real time, and a floating live Video Scopes overlay (Rec.709 Vectorscope, Luma Waveform, RGB Parade, Histogram)

**Sound**
- **Sync clips by audio**: select two or more video or audio clips, such as cameras and a separate microphone, and Avantik lines them up by their sound, even at different speeds. It runs on your computer
- Volume keyframes, fade in and fade out
- **Master audio**: a loudness target (LUFS) and a look-ahead peak limiter for the whole mix, heard in the preview and applied to the export
- Audio normalization for a clip or a whole track (LUFS and peak targets, with peak ceiling protection), **channel routing** (Stereo, Collapse to mono L+R, Left as mono, Right as mono), automatic de-click micro-crossfades when audio clips touch, and equal-power crossfades when overlapping audio clips on the same track
- EQ, compressor (with voice, podcast, music, punch and limiter presets), reverb and distortion, identical in preview and export, with a mix level meter
- Voice isolation, on-device (Mel-Band RoFormer on Mac, HTDemucs ONNX on Windows and Linux): keep only the voice, or remove it and keep the music and ambience
- **Sound Effects (Sounds) panel**: browse, preview and drag free CC0 sound effects straight onto audio tracks — includes a built-in CC0 starter pack (works offline), live search on Wikimedia Commons and Internet Archive, optional Freesound API key support, and one-click saving to a permanent offline SFX library

**Captions**
- Local Whisper captions: transcribe a single clip or the entire project at once (video and audio clips, skipping muted tracks and deduplicating repeated cuts of the same source file), with phrases timed from word timings locally with GPU acceleration (Metal on Mac, Vulkan/CPU on Windows)
- **Edit by transcript**: read the speech as text, delete words to cut the video on every track, see every pause in the text and cut one or all of them, and find hesitations and repeated words, all on your computer. Noise does not hide the pauses, and clips added later are transcribed by themselves
- A captions list that follows the timeline: edit in place, ⌘Enter for a second line, Enter to split a caption at the word Whisper heard
- Caption tracks that always stay in front of every other track, one button to give every caption the position and scale of the one you placed, and an ALL CAPS toggle that keeps the original text
- **Text background** on any text or caption: one box per line or one for the whole paragraph, with color, opacity, spacing and corners from square to pill
- Import `.srt` and `.vtt` captions as editable text clips
- Export captions as `.srt` or `.txt`, or copy them as plain text

**The app**
- An opening panel with your latest projects and their thumbnails: open, duplicate, render, package or delete
- Save by typing a name. Each project gets its own folder, in a place you can choose. Deleting a project goes to the Trash and never breaks others that use its files
- Claude connection (MCP), with a status indicator in the top bar. One call can change many clips or write a whole animation. It follows Link and No gaps, and it can organize media folders, read the transcript to suggest cuts, track faces and objects, and apply a brand kit
- Fast parallel export with hardware encoding
- **Brand kits by client**: colors, fonts, caption style, logo and outro, applied to any project in one step
- **Version history**: a version is kept as you work and each time you save, in a few KB, with a thumbnail, and restored in one step that you can undo. Save a favorite version with one click to keep it for good
- Nine color schemes, including a light one, and Settings organized in tabs
- Interface in English or Brazilian Portuguese, three interface sizes, panels you can resize by dragging their edges, and one place to see and clear caches and downloaded models
- Self-contained **`.avntk` project packaging** (bundles project JSON + all media, fonts and LUTs into one portable file; opening it creates a regular project folder), **interactive Missing Media Relink** (locate individually or recursively search a folder), autosave at every change with a backup copy if a save fails, crash recovery, and clear error messages with codes and local logs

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

- **The first use of Whisper captions** (and local AI models on Windows), to download the models once
- **Online sound effects search** in the Sounds panel (Wikimedia Commons, Internet Archive, optional Freesound). Built-in starter sounds and anything you save offline work with no internet
- **Google Fonts**, when a project uses one. Fonts installed on your computer or imported from a file work offline. The app also asks Google Fonts for its own interface font when it opens, and uses a system font if it can't get it
- **The Claude connection**, which is optional and off by default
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
- **Raw streams (`.h264` `.264` `.hevc` `.265`)**: accepted, but export fails for now. Put them in an `.mp4` first.
- **Camera RAW (`.dng` `.cr2` `.cr3` `.nef` `.arw` `.raf` `.orf` `.rw2`)**: converted by macOS, so it depends on your camera model. Not tested yet.
- **`.heif` `.ogv` `.amr` `.ape`**: accepted, but not tested yet.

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

## Coming next

- 🤝 An AI co-editor panel inside the app, with shared presets
- 🎙️ More local, token-free tools

## Your files are yours

Avantik is free software and projects are open JSON. No account, no telemetry, no update that can lock you out of your own work. If you connect Claude, what it reads from your project, frames and captions included, goes to your own Claude account.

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

To connect Claude, open **File › Claude Connection…**, turn it on and copy the command it shows.

## Local Whisper captions

Click **Generate captions**, or choose **File › Generate Captions…**, to transcribe a video clip on the timeline. Avantik groups Whisper's word timings into short phrases and adds one editable text clip per phrase on a caption track, following the clip's in-point and speed. Whisper listens to the isolated voice, so background noise gets in the way less; the sound of your project does not change. The **Captions** list, on the left bar, shows them in timeline order to edit, split or delete. The same window copies them as plain text or saves them as `.srt` or `.txt`.

On first use, Avantik downloads the multilingual `large-v3-turbo-q5_0` model (about 550 MB) and checks its hash. On macOS, [whisper.cpp](https://github.com/ggml-org/whisper.cpp) v1.9.6 with Metal ships inside the app (or builds on first use if compiled without `whisper/build.sh`, requiring Git and Xcode command line tools); on Windows, the prebuilt Vulkan/CPU engine downloads once alongside the model; on Linux, `whisper.cpp` builds automatically with CMake (CUDA/Vulkan when available, otherwise CPU). Everything stays in `~/Library/Application Support/Avantik/Whisper` (macOS), `%APPDATA%\Avantik\Whisper` (Windows) or `~/.config/Avantik/Whisper` (Linux), and the audio never leaves your computer. Word timing comes from whisper.cpp's DTW alignment, which stays steady over background music. Review the captions before delivery: the model can still mishear a word.

The full manual, with every feature and command, is in [docs/MANUAL.md](docs/MANUAL.md) (in Portuguese).

## License

Copyright © 2026 Adel The Human. Avantik is free software under the [GNU General Public License v3.0](LICENSE): you can use, study, change and share it, and versions you distribute must stay under the same license, with their source code. The FFmpeg that ships inside the app is a separate program under the LGPL.

## Status

Pre-alpha. Used daily for real client work, but changing fast. Back up your projects.
