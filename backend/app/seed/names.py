"""Russian full names with gender agreement (surname, first name, patronymic)."""

import random

MALE_FIRST = [
    "Иван", "Пётр", "Алексей", "Сергей", "Дмитрий", "Андрей",
    "Михаил", "Николай", "Олег", "Виктор", "Павел", "Юрий",
]  # fmt: skip
FEMALE_FIRST = [
    "Анна", "Мария", "Елена", "Ольга", "Наталья",
    "Ирина", "Татьяна", "Светлана", "Юлия", "Екатерина",
]  # fmt: skip
# Masculine forms; the feminine one adds "а" (Иванов → Иванова).
SURNAMES = [
    "Иванов", "Петров", "Смирнов", "Кузнецов", "Попов", "Соколов", "Лебедев",
    "Козлов", "Новиков", "Морозов", "Волков", "Соловьёв", "Васильев", "Зайцев",
    "Павлов", "Семёнов", "Голубев", "Виноградов", "Богданов", "Воробьёв",
]  # fmt: skip
# Patronymic stems: "Иван" → Иванович / Ивановна, "Сергее" → Сергеевич / Сергеевна.
PATRONYMIC_ROOTS = ["Иван", "Петр", "Алексее", "Сергее", "Дмитрие", "Андрее", "Михайл", "Николае"]


def full_name(rng: random.Random) -> str:
    female = rng.random() < 0.4
    surname = rng.choice(SURNAMES) + ("а" if female else "")
    first = rng.choice(FEMALE_FIRST if female else MALE_FIRST)
    root = rng.choice(PATRONYMIC_ROOTS)
    base = root if root.endswith("е") else root + "о"
    patronymic = base + ("вна" if female else "вич")
    return f"{surname} {first} {patronymic}"
