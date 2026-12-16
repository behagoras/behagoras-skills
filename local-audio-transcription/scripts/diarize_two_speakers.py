# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = [
#   "numpy",
#   "resemblyzer",
#   "scikit-learn",
#   "setuptools<81",
#   "soundfile",
# ]
# ///

import argparse
import json
import re
from pathlib import Path

import numpy as np
import soundfile as sf
from resemblyzer import VoiceEncoder, preprocess_wav
from sklearn.cluster import KMeans


def clean_text(text):
    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    return re.sub(r"\s+", " ", text).strip()


def normalize(vector):
    norm = np.linalg.norm(vector)
    return vector / norm if norm else vector


def merge_segments(segments, max_gap=0.65, max_duration=10.0):
    chunks = []
    current = None
    for segment in sorted(segments, key=lambda item: float(item["start"])):
        item = {
            "start": float(segment["start"]),
            "end": float(segment["end"]),
            "parts": [str(segment["text"])],
        }
        if current is None:
            current = item
            continue
        gap = item["start"] - current["end"]
        duration = item["end"] - current["start"]
        punctuation_break = bool(re.search(r"[.!?]$", clean_text(" ".join(current["parts"])))) and gap >= 0.25
        if gap <= max_gap and duration <= max_duration and not punctuation_break:
            current["end"] = item["end"]
            current["parts"].extend(item["parts"])
        else:
            current["text"] = clean_text(" ".join(current.pop("parts")))
            chunks.append(current)
            current = item
    if current is not None:
        current["text"] = clean_text(" ".join(current.pop("parts")))
        chunks.append(current)
    return chunks


def embed_chunk(encoder, audio, sample_rate, chunk):
    left = max(0, int(chunk["start"] * sample_rate))
    right = min(len(audio), int(chunk["end"] * sample_rate))
    if right - left < int(0.45 * sample_rate):
        return None
    wave = preprocess_wav(audio[left:right], source_sr=sample_rate)
    if len(wave) < int(0.45 * 16000):
        return None
    return normalize(encoder.embed_utterance(wave))


def cluster_two(vectors):
    matrix = np.vstack(vectors)
    labels = KMeans(n_clusters=2, n_init=20, random_state=0).fit_predict(matrix)
    centroids = np.vstack([
        normalize(np.mean(matrix[labels == cluster], axis=0))
        for cluster in (0, 1)
    ])
    return labels, centroids


def main():
    parser = argparse.ArgumentParser(description="Cluster Apple speech windows into two speakers.")
    parser.add_argument("audio", type=Path)
    parser.add_argument("apple_json", type=Path)
    parser.add_argument("output_json", type=Path)
    parser.add_argument("--speaker-1", default="Speaker 1")
    parser.add_argument("--speaker-2", default="Speaker 2")
    args = parser.parse_args()

    audio, sample_rate = sf.read(args.audio, dtype="float32")
    if audio.ndim > 1:
        audio = np.mean(audio, axis=1)
    segments = json.loads(args.apple_json.read_text(encoding="utf-8"))
    embedding_chunks = merge_segments(segments)
    if not embedding_chunks:
        raise SystemExit("Apple returned no speech segments; diarization cannot continue.")

    encoder = VoiceEncoder(device="cpu")
    embedded = []
    usable_indexes = []
    for index, chunk in enumerate(embedding_chunks):
        vector = embed_chunk(encoder, audio, sample_rate, chunk)
        if vector is not None:
            embedded.append(vector)
            usable_indexes.append(index)

    if len(embedded) < 2:
        labeled_segments = [
            {
                "start": float(segment["start"]),
                "end": float(segment["end"]),
                "text": clean_text(segment["text"]),
                "speaker": args.speaker_1,
                "confidence": 0.0,
            }
            for segment in segments
        ]
    else:
        labels, centroids = cluster_two(embedded)
        first_cluster = int(labels[0])
        for chunk_index, vector, label in zip(usable_indexes, embedded, labels):
            similarities = vector @ centroids.T
            embedding_chunks[chunk_index]["speaker"] = args.speaker_1 if int(label) == first_cluster else args.speaker_2
            embedding_chunks[chunk_index]["confidence"] = min(1.0, abs(float(similarities[0] - similarities[1])) / 0.16)
        classified = [index for index, chunk in enumerate(embedding_chunks) if "speaker" in chunk]
        for index, chunk in enumerate(embedding_chunks):
            if "speaker" not in chunk:
                nearest = min(classified, key=lambda candidate: abs(embedding_chunks[candidate]["start"] - chunk["start"]))
                chunk["speaker"] = embedding_chunks[nearest]["speaker"]
                chunk["confidence"] = 0.0

        labeled_segments = []
        for segment in segments:
            start = float(segment["start"])
            end = float(segment["end"])
            midpoint = (start + end) / 2
            candidates = [
                chunk for chunk in embedding_chunks
                if chunk["start"] <= midpoint <= chunk["end"]
            ]
            chunk = candidates[0] if candidates else min(
                embedding_chunks,
                key=lambda item: min(abs(item["start"] - midpoint), abs(item["end"] - midpoint)),
            )
            labeled_segments.append({
                "start": start,
                "end": end,
                "text": clean_text(segment["text"]),
                "speaker": chunk["speaker"],
                "confidence": chunk["confidence"],
            })

    chunks = labeled_segments

    args.output_json.write_text(json.dumps(chunks, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    counts = {args.speaker_1: 0, args.speaker_2: 0}
    for chunk in chunks:
        counts[chunk["speaker"]] = counts.get(chunk["speaker"], 0) + 1
    print(json.dumps({"chunks": len(chunks), "counts": counts, "output": str(args.output_json)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
