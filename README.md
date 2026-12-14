# PurrClip

Game clips for Linux, like Medal.tv but open and local. A replay buffer records your
screen in the background. Press one key and the last 30 seconds become a clip file.

Dark pastel theme. No cloud, no account, no upload.

## What it does

- **Replay buffer** - `gpu-screen-recorder` keeps the last N seconds in memory.
- **Save key** - press `Super+F10` and the clip lands in the `clips` folder.
- **Clip feed** - a grid of clips with thumbnails, length, size and time.
- **Player** - watch a clip in the app, or open it in your video player.
- **Settings** - clip length, frame rate, screen, audio, folder and keys.

## Requirements

| Program | Why |
| --- | --- |
| `gpu-screen-recorder` | records the screen and keeps the replay buffer |
| `ffmpeg` | makes the clip thumbnails |
| Node.js and npm | runs the app (Electron) |

On Arch:

```bash
sudo pacman -S gpu-screen-recorder ffmpeg nodejs npm
```

## Install from the repo

One line, no download step:

```bash
curl -fsSL https://raw.githubusercontent.com/endclosure/Purrclip/main/install.sh | bash
```

Or clone it and run the script yourself:

```bash
git clone https://github.com/endclosure/Purrclip.git
cd Purrclip
./install.sh
```

Both ways copy the app to `~/.local/share/purrclip`, add a launcher, an icon and a
menu entry. After that PurrClip shows up in your app menu, in your app launcher
search and in your file searcher. Start it with `purrclip`.

To remove it:

```bash
./install.sh --uninstall
```

When you run the one line install, remove it with:

```bash
curl -fsSL https://raw.githubusercontent.com/endclosure/Purrclip/main/install.sh | bash -s -- --uninstall
```

## Update the app

```bash
purrclip --update
```

The command downloads the newest version from GitHub and installs it over the
old one. Your clips and your settings stay where they are.

## Run from the source folder

```bash
npm install
npm start
```

## Pages

- **Home** - buffer state, clip count, disk use, save key, recent clips.
- **Clips** - the feed. Play, open the folder or delete a clip.
- **Settings** - buffer and keybinds.

## Default keys

| Action | Key |
| --- | --- |
| Save the last seconds as a clip | `Super+F10` |
| Show or hide the window | `Super+V` |
| Go to Home / Clips / Settings | `Ctrl+1` / `Ctrl+2` / `Ctrl+3` |
| Close the player or hide the window | `Esc` |

To change a key, open Settings and click the key box. The box shows the keys you
press. You can use a single key, such as `F9`, or a key with Super, Control or
Alt. Press Backspace alone to clear the box, then press Save.

## Where files are stored

- Clips: the `clips` folder in the app directory. For an install from the script that
  is `~/.local/share/purrclip/clips`. For `npm start` it is `clips` in the repo.
  You can pick another folder in Settings.
- Settings and thumbnails: `~/.config/PurrClip`

In the Clips feed, each clip has a **Show file location** button. It opens the
folder that holds the clip, with the file already selected.

Delete a clip in the app and it goes to the trash.
