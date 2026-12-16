import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = SKILL_DIR / "scripts"


def find_executable(name, explicit=None, candidates=()):
    if explicit:
        path = Path(explicit).expanduser().resolve()
        if path.is_file():
            return path
        raise SystemExit(f"Executable not found: {path}")
    discovered = shutil.which(name)
    if discovered:
        return Path(discovered)
    for candidate in candidates:
        path = Path(candidate).expanduser()
        if path.is_file():
            return path.resolve()
    raise SystemExit(f"Required executable not found: {name}")


def find_model(explicit, names):
    if explicit:
        path = Path(explicit).expanduser().resolve()
        if path.is_file():
            return path
        raise SystemExit(f"Model not found: {path}")
    roots = [
        Path(os.environ.get("WHISPER_CPP_MODEL_DIR", "~/.local/share/whisper.cpp")).expanduser(),
        Path("/opt/homebrew/share/whisper-cpp/models"),
        Path("/usr/local/share/whisper-cpp/models"),
    ]
    for root in roots:
        for name in names:
            candidate = root / name
            if candidate.is_file():
                return candidate.resolve()
    raise SystemExit(f"Model not found. Looked for {', '.join(names)}; pass an explicit model path.")


def run(command, log_path=None):
    display = " ".join(str(part) for part in command)
    print(f"+ {display}", file=sys.stderr)
    completed = subprocess.run(command, text=True, capture_output=True)
    if log_path:
        Path(log_path).write_text(completed.stdout + completed.stderr, encoding="utf-8")
    if completed.returncode:
        if completed.stdout:
            print(completed.stdout, file=sys.stderr)
        if completed.stderr:
            print(completed.stderr, file=sys.stderr)
        raise SystemExit(f"Command failed with exit code {completed.returncode}: {display}")
    if log_path:
        print(f"  completed; log: {log_path}", file=sys.stderr)
    else:
        if completed.stdout:
            print(completed.stdout, end="")
        if completed.stderr:
            print(completed.stderr, end="", file=sys.stderr)
    return completed


def parse_args():
    parser = argparse.ArgumentParser(description="Transcribe local audio with Apple Speech, whisper.cpp, and two-speaker clustering.")
    parser.add_argument("input", nargs="?", type=Path)
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--locale", default="es-MX")
    parser.add_argument("--language", default="es")
    parser.add_argument("--speaker-1", default="Speaker 1")
    parser.add_argument("--speaker-2", default="Speaker 2")
    parser.add_argument("--title")
    parser.add_argument("--whisper-cli")
    parser.add_argument("--whisper-model")
    parser.add_argument("--vad-model")
    parser.add_argument("--uv")
    parser.add_argument("--check", action="store_true", help="Check dependencies without transcribing.")
    return parser.parse_args()


def resolve_dependencies(args):
    dependencies = {
        "afconvert": find_executable("afconvert"),
        "swiftc": find_executable("swiftc"),
        "whisper_cli": find_executable("whisper-cli", args.whisper_cli),
        "uv": find_executable("uv", args.uv, ("~/.local/bin/uv", "~/.aisuite/bin/uv")),
        "whisper_model": find_model(args.whisper_model, ("ggml-large-v3-turbo.bin", "ggml-large-v3.bin")),
        "vad_model": find_model(args.vad_model, ("ggml-silero-v6.2.0.bin", "ggml-silero-v6.1.0.bin")),
    }
    return dependencies


def main():
    args = parse_args()
    dependencies = resolve_dependencies(args)
    if args.check:
        print(json.dumps({key: str(value) for key, value in dependencies.items()}, indent=2))
        return
    if args.input is None:
        raise SystemExit("INPUT_AUDIO is required unless --check is used.")
    input_path = args.input.expanduser().resolve()
    if not input_path.is_file():
        raise SystemExit(f"Input audio not found: {input_path}")
    output_dir = (args.output_dir or input_path.with_name(f"{input_path.stem}-transcription")).expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    tools_dir = output_dir / ".tools"
    tools_dir.mkdir(exist_ok=True)

    wave_path = output_dir / "audio-mono-16khz.wav"
    apple_json = output_dir / "apple-speech.json"
    apple_diarized = output_dir / "apple-diarized.json"
    whisper_prefix = output_dir / "whisper-vad-source"
    whisper_json = whisper_prefix.with_suffix(".json")
    whisper_srt = whisper_prefix.with_suffix(".srt")
    apple_binary = tools_dir / "apple_transcribe"

    run([
        str(dependencies["afconvert"]), str(input_path), "-o", str(wave_path),
        "-f", "WAVE", "-d", "LEI16@16000", "-c", "1",
    ], output_dir / "convert.log")
    run([
        str(dependencies["swiftc"]), "-parse-as-library",
        str(SCRIPTS_DIR / "apple_transcribe.swift"), "-o", str(apple_binary),
    ], output_dir / "apple-compile.log")
    run([str(apple_binary), str(wave_path), str(apple_json), args.locale], output_dir / "apple.log")
    run([
        str(dependencies["whisper_cli"]),
        "-m", str(dependencies["whisper_model"]),
        "-f", str(wave_path),
        "-l", args.language,
        "--vad", "-vm", str(dependencies["vad_model"]),
        "-ojf", "-osrt", "-of", str(whisper_prefix),
    ], output_dir / "whisper.log")
    run([
        str(dependencies["uv"]), "run", str(SCRIPTS_DIR / "diarize_two_speakers.py"),
        str(wave_path), str(apple_json), str(apple_diarized),
        "--speaker-1", args.speaker_1, "--speaker-2", args.speaker_2,
    ], output_dir / "diarization.log")
    run([
        sys.executable, str(SCRIPTS_DIR / "build_outputs.py"),
        str(apple_diarized), str(whisper_json), str(whisper_srt), str(output_dir),
        "--title", args.title or f"{input_path.stem}, transcripción comparada",
        "--source-name", input_path.name,
    ], output_dir / "build.log")
    print(f"Outputs written to {output_dir}")


if __name__ == "__main__":
    main()
