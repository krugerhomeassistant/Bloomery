"""Loggable tag catalog: single source of truth for backend + frontend (served at /api/catalog)."""

from .i18n import _

CATALOG: list[dict] = [
    {
        "id": "symptoms",
        "title": "Symptoms",
        "color": "#FF6F91",
        "items": [
            ("fine", "Everything is fine", "👍"),
            ("cramps", "Cramps", "🌀"),
            ("tender_breasts", "Tender breasts", "🍈"),
            ("swollen_breasts", "Swollen breasts", "🎈"),
            ("headache", "Headache", "🤕"),
            ("pain_free", "Pain-free", "😌"),
            ("ovulation_pain", "Ovulation pain", "🔸"),
            ("migraine", "Migraine without aura", "🤕"),
            ("migraine_aura", "Migraine with aura", "✨"),
            ("leg_pain", "Leg pain", "🦵"),
            ("vulvar_pain", "Vulvar pain", "🔹"),
            ("lower_back_pain", "Lower back pain", "🔻"),
            ("pms", "PMS", "🗓️"),
            ("acne", "Acne", "🔴"),
            ("backache", "Backache", "🦴"),
            ("fatigue", "Fatigue", "🥱"),
            ("cravings", "Cravings", "🍫"),
            ("insomnia", "Insomnia", "🌙"),
            ("abdominal_pain", "Abdominal pain", "😣"),
            ("vaginal_itching", "Vaginal itching", "🌵"),
            ("vaginal_dryness", "Vaginal dryness", "🏜️"),
            ("dizziness", "Dizziness", "💫"),
            ("hot_flashes", "Hot flashes", "🔥"),
            ("night_sweats", "Night sweats", "💦"),
            ("brain_fog", "Brain fog", "🌫️"),
            ("joint_pain", "Joint pain", "🦵"),
            ("palpitations", "Palpitations", "💓"),
        ],
    },
    {
        "id": "skin",
        "title": "Skin",
        "color": "#BE5677",
        "normal": "normal_skin",
        "relatedSymptoms": ["acne"],
        "items": [
            ("normal_skin", "Normal skin", "✨"),
            ("dry_skin", "Dry skin", "🏜️"),
            ("oily_skin", "Oily skin", "💧"),
            ("itchy_skin", "Itchy skin", "🪶"),
        ],
    },
    {
        "id": "hair",
        "title": "Hair and scalp",
        "color": "#906140",
        "normal": "normal_hair",
        "items": [
            ("normal_hair", "Normal hair and scalp", "✨"),
            ("dry_hair", "Dry hair", "🌾"),
            ("oily_hair", "Oily hair", "💧"),
            ("itchy_scalp", "Itchy scalp", "🪶"),
            ("dry_scalp", "Dry scalp", "❄️"),
            ("hair_loss", "Hair loss", "🪮"),
        ],
    },
    {
        "id": "breasts",
        "title": "Breasts",
        "color": "#B45385",
        "normal": "no_breast_symptoms",
        "relatedSymptoms": ["tender_breasts", "swollen_breasts"],
        "items": [
            ("no_breast_symptoms", "No breast symptoms", "👍"),
            ("heavy_breasts", "Heavy breasts", "⚖️"),
            ("nipple_discharge", "Nipple discharge", "💧"),
        ],
    },
    {
        "id": "bladder",
        "title": "Bladder",
        "color": "#197B89",
        "normal": "no_bladder_symptoms",
        "items": [
            ("no_bladder_symptoms", "No bladder symptoms", "👍"),
            ("urinary_urgency", "Urinary urgency", "🚻"),
            ("burning_urination", "Burning during urination", "🔥"),
            ("urine_leakage", "Urine leakage", "💧"),
        ],
    },
    {
        "id": "sleep",
        "relatedSymptoms": ["insomnia", "night_sweats"],
        "title": "Sleep",
        "color": "#6366F1",
        "items": [
            ("woke_rested", "Woke up rested", "🌤️"),
            ("woke_tired", "Woke up tired", "🥱"),
            ("restless_sleep", "Restless sleep", "🛏️"),
            ("vivid_dreams", "Vivid dreams", "💫"),
        ],
    },
    {
        "id": "mood",
        "title": "Mood",
        "color": "#FFA940",
        "items": [
            ("calm", "Calm", "😌"),
            ("happy", "Happy", "😊"),
            ("energetic", "Energetic", "⚡"),
            ("frisky", "Frisky", "😏"),
            ("mood_swings", "Mood swings", "🎢"),
            ("irritated", "Irritated", "😤"),
            ("sad", "Sad", "😢"),
            ("anxious", "Anxious", "😰"),
            ("depressed", "Depressed", "😞"),
            ("guilty", "Feeling guilty", "😔"),
            ("obsessive", "Obsessive thoughts", "🔁"),
            ("low_energy", "Low energy", "🪫"),
            ("apathetic", "Apathetic", "😐"),
            ("confused", "Confused", "😵‍💫"),
            ("loss_of_control", "Feeling out of control", "😵‍💫"),
            ("sensitive", "Sensitive", "🥹"),
            ("angry", "Angry", "😠"),
            ("confident", "Confident", "😎"),
            ("excited", "Excited", "🤩"),
            ("restless", "Restless", "😬"),
            ("insecure", "Insecure", "🫣"),
            ("grateful", "Grateful", "🙏"),
            ("even_tempered", "Even-tempered", "🙂"),
            ("self_critical", "Very self-critical", "🪞"),
        ],
    },
    {
        "id": "mind",
        "title": "Focus and motivation",
        "color": "#D97706",
        "items": [
            ("forgetful", "Forgetful", "💭"),
            ("focused", "Focused", "🎯"),
            ("unfocused", "Unfocused", "🌫️"),
            ("motivated", "Motivated", "🚀"),
            ("unmotivated", "Unmotivated", "🛋️"),
            ("creative", "Creative", "🎨"),
            ("uncreative", "Not feeling creative", "🖍️"),
            ("productive", "Productive", "✅"),
            ("unproductive", "Unproductive", "⏸️"),
        ],
    },
    {
        "id": "sex",
        "title": "Sex and sex drive",
        "color": "#E84393",
        "items": [
            ("none", "Didn't have sex", "🚫"),
            ("protected", "Protected sex", "🛡️"),
            ("unprotected", "Unprotected sex", "💞"),
            ("oral", "Oral sex", "👄"),
            ("anal", "Anal sex", "🍑"),
            ("masturbation", "Masturbation", "✋"),
            ("sensual_touch", "Sensual touch", "🤲"),
            ("toys", "Sex toys", "🎀"),
            ("orgasm", "Orgasm", "🎆"),
            ("high_drive", "High sex drive", "📈"),
            ("neutral_drive", "Neutral sex drive", "➖"),
            ("low_drive", "Low sex drive", "📉"),
        ],
    },
    {
        "id": "discharge",
        "title": "Vaginal discharge",
        "color": "#9B7BF7",
        "items": [
            ("none", "No discharge", "⚪"),
            ("creamy", "Creamy", "🥛"),
            ("watery", "Watery", "💧"),
            ("sticky", "Sticky", "🍯"),
            ("egg_white", "Egg white", "🥚"),
            ("spotting", "Spotting", "🩸"),
            ("unusual", "Unusual", "⚠️"),
            ("clumpy", "Clumpy white", "☁️"),
            ("gray", "Gray", "🩶"),
        ],
    },
    {
        "id": "digestion",
        "title": "Digestion and stool",
        "color": "#20C997",
        "items": [
            ("nausea", "Nausea", "🤢"),
            ("vomiting", "Vomiting", "🤮"),
            ("bloating", "Bloating", "🎈"),
            ("constipation", "Constipation", "🧱"),
            ("diarrhea", "Diarrhea", "🌊"),
        ],
    },
    {
        "id": "period_products",
        "title": "Period products",
        "color": "#E84368",
        "items": [
            ("tampon", "Tampon", "🩸"),
            ("pad", "Menstrual pad", "🩸"),
            ("liner", "Panty liner", "💧"),
            ("cup", "Menstrual cup", "🫗"),
            ("period_underwear", "Period underwear", "🩲"),
        ],
    },
    {
        "id": "activity",
        "title": "Physical activity",
        "color": "#3BA7F5",
        "items": [
            ("none", "Didn't exercise", "🛋️"),
            ("yoga", "Yoga", "🧘"),
            ("gym", "Gym", "🏋️"),
            ("pilates", "Pilates", "🧘"),
            ("strength_training", "Strength training", "🏋️"),
            ("aerobics", "Aerobics & dancing", "💃"),
            ("running", "Running", "🏃"),
            ("cycling", "Cycling", "🚴"),
            ("swimming", "Swimming", "🏊"),
            ("team_sports", "Team sports", "⚽"),
            ("walking", "Walking", "🚶"),
        ],
    },
    {
        "id": "pill",
        "title": "Oral contraceptives",
        "color": "#6C8EF5",
        "items": [
            ("taken", "Taken on time", "💊"),
            ("missed", "Missed pill", "⏰"),
            ("double", "Double dose", "✌️"),
        ],
    },
    {
        "id": "other",
        "title": "Other",
        "color": "#8E9AAF",
        "items": [
            ("travel", "Travel", "✈️"),
            ("stress", "Stress", "🌪️"),
            ("meditation", "Meditation", "🕯️"),
            ("journaling", "Journaling", "📓"),
            ("kegels", "Kegel exercises", "💪"),
            ("breathing", "Breathing exercises", "🌬️"),
            ("illness", "Disease or injury", "🤒"),
            ("alcohol", "Alcohol", "🍷"),
        ],
    },
    {
        "id": "ovulation_test",
        "title": "Ovulation test",
        "color": "#14B8A6",
        "items": [
            ("negative", "Test: negative", "➖"),
            ("positive", "Test: positive", "➕"),
            ("none", "Didn't take tests", "🚫"),
        ],
    },
    {
        "id": "pregnancy_test",
        "title": "Pregnancy test",
        "color": "#F472B6",
        "items": [
            ("negative", "Test: negative", "➖"),
            ("faint", "Faint line", "〰️"),
            ("positive", "Test: positive", "➕"),
            ("none", "Didn't take tests", "🚫"),
        ],
    },
]

BODY_GROUPS = {c["id"]: c for c in CATALOG if "normal" in c}

# Each pair excludes only the other item, leaving independent observations intact.
CONFLICTS = {
    **{
        cat: [(group["normal"], item) for item, _, _emoji in group["items"] if item != group["normal"]]
        for cat, group in BODY_GROUPS.items()
    },
    "sleep": [("woke_rested", "woke_tired")],
    "activity": [
        ("none", item)
        for category in CATALOG
        if category["id"] == "activity"
        for item, _, _emoji in category["items"]
        if item != "none"
    ],
    "mind": [
        ("focused", "unfocused"),
        ("motivated", "unmotivated"),
        ("creative", "uncreative"),
        ("productive", "unproductive"),
    ],
    "symptoms": [
        ("pain_free", item)
        for item in (
            "cramps",
            "headache",
            "backache",
            "abdominal_pain",
            "joint_pain",
            "ovulation_pain",
            "migraine",
            "migraine_aura",
            "leg_pain",
            "vulvar_pain",
            "lower_back_pain",
        )
    ],
}


PAIN_TAGS = {item for left, item in CONFLICTS["symptoms"] if left == "pain_free"}


def has_new_conflict(tags: dict, previous: dict | None = None) -> bool:
    """Let users edit unrelated fields on old logs without discarding history."""
    symptoms = set(tags.get("symptoms", []))
    # Existing symptoms keep their original category in saved logs and shortcuts.
    for cat, group in BODY_GROUPS.items():
        if group["normal"] in tags.get(cat, []) and symptoms.intersection(group.get("relatedSymptoms", [])):
            return True
    for key, present, absent in (
        ("pain_level", PAIN_TAGS, {"pain_free", "fine"}),
        ("hot_flash_level", {"hot_flashes"}, {"fine"}),
    ):
        if (level := tags.get(key)) and symptoms & (present if level == ["0"] else absent):
            return True
    for category, pairs in CONFLICTS.items():
        current = tags.get(category, [])
        old = (previous or {}).get(category, [])
        for a, b in pairs:
            if a in current and b in current and not (a in old and b in old):
                return True
    return False


FLOW = [
    ("spotting", "Spotting", "🩸"),
    ("light", "Light", "💧"),
    ("medium", "Medium", "💧💧"),
    ("heavy", "Heavy", "💧💧💧"),
    ("very_heavy", "Very heavy", "💧💧💧💧"),
]


def catalog_json() -> dict:
    return {
        "flow": [{"id": i, "label": _(l), "emoji": e} for i, l, e in FLOW],
        "categories": [
            {
                **{k: v for k, v in c.items() if k != "items"},
                "title": _(c["title"]),
                **({"conflicts": CONFLICTS[c["id"]]} if c["id"] in CONFLICTS else {}),
                "items": [{"id": i, "label": _(l), "emoji": e} for i, l, e in c["items"]],
            }
            for c in CATALOG
        ],
    }


LABELS: dict[str, str] = {f"{c['id']}:{i}": l for c in CATALOG for i, l, _e in c["items"]}
VALID: dict[str, set[str]] = {c["id"]: {i for i, _l, _e in c["items"]} for c in CATALOG}
