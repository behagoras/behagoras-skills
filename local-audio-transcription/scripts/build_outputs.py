import argparse
import json
import re
import shutil
from pathlib import Path


def clean_text(text):
    text = re.sub(r"\s+([,.;:!?])", r"\1", str(text))
    return re.sub(r"\s+", " ", text).strip()


def format_time(seconds, srt=False):
    milliseconds = max(0, int(round(float(seconds) * 1000)))
    hours, remainder = divmod(milliseconds, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    secs, millis = divmod(remainder, 1000)
    separator = "," if srt else "."
    return f"{hours:02d}:{minutes:02d}:{secs:02d}{separator}{millis:03d}"


def overlap(left, right):
    return max(0.0, min(left["end"], right["end"]) - max(left["start"], right["start"]))


def write_srt(path, items):
    blocks = []
    for index, item in enumerate(items, 1):
        blocks.append(
            f"{index}\n{format_time(item['start'], True)} --> {format_time(item['end'], True)}\n"
            f"{item['speaker']}: {clean_text(item['text'])}"
        )
    path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")


def whisper_segments(payload):
    output = []
    for segment in payload.get("transcription", []):
        offsets = segment.get("offsets", {})
        start = float(offsets.get("from", 0)) / 1000.0
        end = float(offsets.get("to", offsets.get("from", 0))) / 1000.0
        text = clean_text(segment.get("text", ""))
        if text and end > start:
            output.append({"start": start, "end": end, "text": text, "source": "Whisper"})
    return output


def combine(apple, whisper):
    combined = []
    covered = set()
    for item in whisper:
        candidates = [(overlap(item, chunk), index, chunk) for index, chunk in enumerate(apple)]
        candidates = [candidate for candidate in candidates if candidate[0] > 0]
        if not candidates:
            continue
        _, _, best = max(candidates, key=lambda candidate: candidate[0])
        for amount, index, chunk in candidates:
            if amount >= 0.05:
                covered.add(index)
        combined.append({
            **item,
            "start": max(item["start"], min(chunk["start"] for _, _, chunk in candidates)),
            "end": min(item["end"], max(chunk["end"] for _, _, chunk in candidates)),
            "speaker": best["speaker"],
            "confidence": best.get("confidence", 0.0),
        })

    for index, chunk in enumerate(apple):
        if index not in covered:
            combined.append({
                "start": chunk["start"],
                "end": chunk["end"],
                "speaker": chunk["speaker"],
                "confidence": chunk.get("confidence", 0.0),
                "text": chunk["text"],
                "source": "Apple",
            })
    return merge_lines(sorted(combined, key=lambda item: (item["start"], item["end"])))


def merge_lines(items):
    merged = []
    for item in items:
        if merged:
            previous = merged[-1]
            gap = item["start"] - previous["end"]
            duration = item["end"] - previous["start"]
            sentence_break = bool(re.search(r"[.!?]$", previous["text"])) and duration >= 8.0
            if item["speaker"] == previous["speaker"] and gap <= 0.8 and duration <= 20.0 and not sentence_break:
                previous["end"] = max(previous["end"], item["end"])
                previous["text"] = clean_text(previous["text"] + " " + item["text"])
                previous["confidence"] = min(previous.get("confidence", 0.0), item.get("confidence", 0.0))
                previous["source"] = previous["source"] if previous["source"] == item["source"] else "Apple + Whisper"
                continue
        merged.append(dict(item))
    return merged


def main():
    parser = argparse.ArgumentParser(description="Build Markdown and SRT outputs from Apple and Whisper results.")
    parser.add_argument("apple_diarized", type=Path)
    parser.add_argument("whisper_json", type=Path)
    parser.add_argument("whisper_srt", type=Path)
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--title", default="Audio transcription")
    parser.add_argument("--source-name", default="audio")
    args = parser.parse_args()

    apple = json.loads(args.apple_diarized.read_text(encoding="utf-8"))
    whisper_payload = json.loads(args.whisper_json.read_text(encoding="utf-8"))
    whisper = whisper_segments(whisper_payload)
    combined = combine(apple, whisper)
    args.output_dir.mkdir(parents=True, exist_ok=True)

    apple_srt = args.output_dir / "apple-with-speakers.srt"
    combined_srt = args.output_dir / "combined-with-speakers.srt"
    whisper_dest = args.output_dir / "whisper-vad.srt"
    markdown = args.output_dir / "transcript-comparison.md"
    apple_for_srt = merge_lines([{**item, "source": "Apple"} for item in apple])
    write_srt(apple_srt, apple_for_srt)
    write_srt(combined_srt, combined)
    shutil.copyfile(args.whisper_srt, whisper_dest)

    apple_duration = sum(max(0.0, item["end"] - item["start"]) for item in apple)
    whisper_duration = sum(max(0.0, item["end"] - item["start"]) for item in whisper)
    lines = [
        f"# {args.title}",
        "",
        f"Audio original: `{args.source_name}`.",
        "",
        "Método: Apple SpeechTranscriber aportó las ventanas de voz y whisper.cpp con Silero VAD aportó el borrador principal. Las etiquetas de hablante provienen de clustering de huellas de voz sobre el audio mono.",
        "",
        "## Transcripción combinada",
        "",
    ]
    for item in combined:
        lines.append(
            f"[{format_time(item['start'])} a {format_time(item['end'])}] **{item['speaker']}:** {clean_text(item['text'])}"
        )
        lines.append("")
    lines.extend([
        "## Comparación",
        "",
        f"Apple produjo {len(apple)} ventanas con {apple_duration:.1f} segundos de voz. Whisper produjo {len(whisper)} segmentos con {whisper_duration:.1f} segundos de voz después de VAD.",
        "",
        "Veredicto pendiente de revisión: compare ambos SRT contra el audio y nombre un ganador para tiempos, legibilidad, vocabulario técnico o multilingüe y separación de hablantes.",
        "",
        "## Limitaciones",
        "",
        "La separación de hablantes usa similitud de voz, no canales independientes. Las respuestas breves, las interrupciones y el habla solapada pueden tener una etiqueta incorrecta. Marque como `[inaudible]` cualquier palabra que no pueda verificarse contra el audio.",
        "",
    ])
    markdown.write_text("\n".join(lines), encoding="utf-8")
    manifest = {
        "markdown": str(markdown),
        "combined_srt": str(combined_srt),
        "apple_srt": str(apple_srt),
        "whisper_srt": str(whisper_dest),
        "apple_segments": len(apple),
        "whisper_segments": len(whisper),
        "combined_segments": len(combined),
    }
    (args.output_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
