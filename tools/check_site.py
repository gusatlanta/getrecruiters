"""Fail the build when banned copy or long titles ship."""
import re
import sys
from html import unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Phrases are split so this file does not contain them as whole words.
BANNED = [
    re.compile(r"\b" + "Sco" + "ut" + r"\b", re.I),
    re.compile("video r" + "ésumé", re.I),
    re.compile("video r" + "esume", re.I),
    re.compile("Temp-to-" + "Perm", re.I),
    re.compile("bl" + "ind", re.I),
    re.compile("more than 20 " + "years", re.I),
    re.compile("19" + "98"),
]
SKIP_DIRS = {".git", "tools"}
TEXT_SUFFIXES = {".html", ".txt", ".xml", ".js", ".css", ".yml", ".yaml"}


def files():
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
            continue
        if path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        yield path


def main():
    errors = []
    for path in files():
        text = path.read_text(encoding="utf-8", errors="replace")
        rel = path.relative_to(ROOT)
        for rule in BANNED:
            for match in rule.finditer(text):
                line = text.count("\n", 0, match.start()) + 1
                errors.append(f"{rel}:{line}: banned {match.group(0)!r}")
        # noindex pages (partners.html, ai-recruiting.html) are redirect stubs, not landing pages.
        stub = re.search(r'<meta name="robots" content="noindex"', text)
        if path.suffix == ".html" and path.parent == ROOT and not stub:
            title = re.search(r"<title>(.*?)</title>", text, re.S)
            meta = re.search(r'<meta name="description" content="(.*?)"', text, re.S)
            if not title:
                errors.append(f"{rel}: missing title")
            else:
                shown = unescape(re.sub(r"\s+", " ", title.group(1)).strip())
                if len(shown) > 60:
                    errors.append(f"{rel}: title is {len(shown)} characters: {shown}")
                if not shown.endswith("| GetRecruiters"):
                    errors.append(f"{rel}: title must end with | GetRecruiters: {shown}")
            if not meta:
                errors.append(f"{rel}: missing meta description")
            else:
                shown = unescape(meta.group(1).strip())
                if len(shown) > 155:
                    errors.append(f"{rel}: meta description is {len(shown)} characters")
    if errors:
        print("\n".join(errors))
        sys.exit(1)
    print("site copy check passed")


if __name__ == "__main__":
    main()
