"""Private daily ratings live in the existing tag JSON, never in the symptom catalog."""

from datetime import timedelta

RATINGS = ("energy", "pain_level", "hot_flash_level")
LEVELS = frozenset("01234")


def rating_summary(logs, today, pain_tags):
    """Count calendar days, including days with no row. Never infer a severity from a symptom."""
    result = {key: {"levels": [0] * 5, "unrated": 0, "missing": 30} for key in RATINGS}
    for log in logs:
        if not today - timedelta(days=29) <= log.day <= today:
            continue
        tags = log.tags or {}
        symptoms = set(tags.get("symptoms", []))
        legacy = {
            "energy": bool({"low_energy", "energetic"}.intersection(tags.get("mood", [])) or "fatigue" in symptoms),
            "pain_level": bool(symptoms & pain_tags),
            "hot_flash_level": "hot_flashes" in symptoms,
        }
        for key, counts in result.items():
            if values := tags.get(key):
                counts["levels"][int(values[0])] += 1
            elif legacy[key]:
                counts["unrated"] += 1
            elif key == "pain_level" and "pain_free" in symptoms:
                counts["levels"][0] += 1
            else:
                continue
            counts["missing"] -= 1
    return result
