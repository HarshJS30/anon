import json
import math
import re
from collections import Counter
from pathlib import Path

TOKEN_RE = re.compile(r"[a-z]+(?:'[a-z]+)?", re.IGNORECASE)
DEFAULT_THRESHOLD = 0.72
TRAINING_PATH = Path(__file__).with_name('training.jsonl')


def features(text: str) -> list[str]:
    tokens = [token.lower() for token in TOKEN_RE.findall(text)]
    return tokens + [f'{left}_{right}' for left, right in zip(tokens, tokens[1:])]


class ToxicityClassifier:
    """Small multinomial Naive Bayes baseline trained from local examples."""

    def __init__(self, training_path: Path = TRAINING_PATH, threshold: float = DEFAULT_THRESHOLD):
        counts = {False: Counter(), True: Counter()}
        totals = {False: 0, True: 0}
        examples = {False: 0, True: 0}
        with training_path.open(encoding='utf-8') as source:
            for line in source:
                sample = json.loads(line)
                label = bool(sample['is_toxic'])
                sample_features = features(sample['text'])
                counts[label].update(sample_features)
                totals[label] += len(sample_features)
                examples[label] += 1
        if not examples[False] or not examples[True]:
            raise ValueError('Training data must include both labels')

        self.vocabulary = set(counts[False]) | set(counts[True])
        self.counts = counts
        self.totals = totals
        self.priors = {label: math.log(examples[label] / sum(examples.values())) for label in examples}
        self.threshold = threshold

    def predict(self, text: str) -> dict[str, float | bool]:
        sample_features = features(text)
        vocabulary_size = max(1, len(self.vocabulary))
        log_scores = dict(self.priors)
        for label in (False, True):
            denominator = self.totals[label] + vocabulary_size
            for feature in sample_features:
                log_scores[label] += math.log((self.counts[label][feature] + 1) / denominator)

        difference = max(-60.0, min(60.0, log_scores[True] - log_scores[False]))
        score = 1 / (1 + math.exp(-difference))
        return {'is_toxic': score >= self.threshold, 'score': score}


classifier = ToxicityClassifier()
