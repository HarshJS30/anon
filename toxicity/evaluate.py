import argparse
import json
import socket
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent


def available_port() -> int:
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        return listener.getsockname()[1]


def get_json(url: str, *, data: dict | None = None) -> tuple[dict, float]:
    body = None if data is None else json.dumps(data).encode('utf-8')
    request = Request(url, data=body, headers={'content-type': 'application/json'})
    started = time.perf_counter()
    with urlopen(request, timeout=5) as response:
        result = json.loads(response.read())
    return result, (time.perf_counter() - started) * 1000


def main() -> int:
    parser = argparse.ArgumentParser(description='Evaluate the local toxicity service on its labeled test set.')
    parser.add_argument('--test-set', type=Path, default=ROOT / 'test_set.jsonl')
    args = parser.parse_args()

    samples = [json.loads(line) for line in args.test_set.read_text(encoding='utf-8').splitlines() if line.strip()]
    if len(samples) < 100:
        raise SystemExit('The labeled test set must contain at least 100 messages.')
    if {sample['is_toxic'] for sample in samples} != {True, False}:
        raise SystemExit('The labeled test set must contain toxic and non-toxic messages.')
    training = [json.loads(line) for line in (ROOT / 'training.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
    training_text = {sample['text'].casefold() for sample in training}
    if any(sample['text'].casefold() in training_text for sample in samples):
        raise SystemExit('Test messages must not duplicate a training message.')

    port = available_port()
    base_url = f'http://127.0.0.1:{port}'
    process = subprocess.Popen(
        [sys.executable, '-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', str(port), '--no-access-log'],
        cwd=ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise SystemExit('The toxicity service exited before becoming healthy.')
            try:
                get_json(f'{base_url}/health')
                break
            except (URLError, TimeoutError, OSError):
                time.sleep(0.1)
        else:
            raise SystemExit('The toxicity service did not become healthy within 15 seconds.')

        true_positive = false_positive = false_negative = 0
        latencies = []
        for sample in samples:
            result, latency_ms = get_json(f'{base_url}/classify', data={'text': sample['text']})
            predicted = result['is_toxic']
            expected = sample['is_toxic']
            true_positive += predicted and expected
            false_positive += predicted and not expected
            false_negative += not predicted and expected
            latencies.append(latency_ms)

        precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 0
        recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 0
        mean_latency = sum(latencies) / len(latencies)
        print(f'messages: {len(samples)}')
        print(f'precision: {precision:.4f} ({true_positive} TP, {false_positive} FP)')
        print(f'recall: {recall:.4f} ({true_positive} TP, {false_negative} FN)')
        print(f'mean added latency per message: {mean_latency:.3f} ms (local HTTP request to FastAPI)')
        return 0
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


if __name__ == '__main__':
    raise SystemExit(main())
