"""Expression estimates are camera guesses. A weak reading counts as a missed vote."""

from collections import Counter, deque

LABELS = {"neutral", "happy", "sad", "angry", "surprise", "fear", "disgust"}


class Smoother:
    def __init__(self):
        self.votes = deque(maxlen=5)
        self.last_time = None
        self.person = None

    def update(self, label, confidence, now, person):
        if (
            person != self.person
            or self.last_time is None
            or now - self.last_time > 2.5
            or now < self.last_time
        ):
            self.votes.clear()
        self.last_time, self.person = now, person
        valid = label in LABELS and 0.55 <= confidence <= 1
        self.votes.append((label if valid else None, confidence))
        winner, count = Counter(name for name, _ in self.votes).most_common(1)[0]
        if not winner or count < 3:
            return None
        mean = sum(score for name, score in self.votes if name == winner) / count
        return {"label": winner, "confidence": round(mean, 4), "t": int(now * 1000)}
