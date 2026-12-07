# Google Recorder CLI

A command-line tool for accessing your recordings from [Google Recorder](https://recorder.google.com). List and search recordings, view transcripts, and download audio or transcripts in bulk.

A fork of [dylantmoore/google-recorder-cli](https://github.com/dylantmoore/google-recorder-cli) with improved authentication handling.

## Features

- List and search recordings
- View recording details
- Download individual or bulk transcripts
- Download audio files (M4A)
- Plain text and JSON output
- Speaker-labeled transcripts with timestamps
- Multi-account support
- Automatic Google Recorder API-key capture and validation
- Automatic authentication refresh and recovery

## Requirements

- Node.js 20+
- Google Chrome
- A Google account with recordings at [recorder.google.com](https://recorder.google.com)

## Installation

Clone this fork:

```bash
git clone --branch fix-api-key-capture https://github.com/blakxwhte/google-recorder-cli.git
cd google-recorder-cli
npm install
npm run build
npm link
```

## Authentication

```bash
google-recorder auth
```

Sign in to Google in the Chrome window that opens. The CLI automatically captures the required cookies and API key.

Check authentication:

```bash
google-recorder auth --check
```

Refresh authentication:

```bash
google-recorder auth --refresh
```

No manual cookie or API-key extraction from DevTools is required.

## Commands

```bash
# List recordings
google-recorder list --limit 20

# Search recordings
google-recorder search "meeting"

# View recording details
google-recorder info RECORDING_ID

# View transcript
google-recorder transcript RECORDING_ID

# Save transcript
google-recorder transcript RECORDING_ID -o transcript.txt

# Download audio
google-recorder audio RECORDING_ID -o recording.m4a

# Bulk-download transcripts
google-recorder download -o ./transcripts --limit 100 --skip-existing

# Bulk-download audio
google-recorder download-audio -o ./audio --limit 100 --skip-existing

# JSON output
google-recorder list --json
```

Run `google-recorder --help` for all available commands and options.

## Authentication & Storage

Google Recorder requires authenticated browser cookies and an API key. This fork automatically captures, validates, and refreshes these credentials.

Authentication data is stored locally in:

```text
~/.config/google-recorder/
```

**Keep `auth.json` private.** It contains session credentials and should never be shared or committed to GitHub.

## Notes

This project uses Google Recorder's undocumented web API. Google may change its endpoints or authentication requirements at any time.

## License

MIT
