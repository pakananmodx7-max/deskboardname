#!/usr/bin/env python3
"""Measure the empty space at the foot of each column of a school exam PDF.

Usage: column-gaps.py PDF LEFT_CM MID_CM BODY_BOTTOM_CM

For every column of every page but the last, prints the empty space between
its last line and the foot of the table, and the height of the question that
follows it (the first question of the next column). A gap at least as tall as
that next question (plus TOLERANCE_CM, the planner's own margin for Word's
slightly taller lines) is a NEEDLESS gap: the question would have fitted.

The PDF is LibreOffice's rendering of the Word file (pdftotext -bbox-layout):
evidence of the plan, not proof of Microsoft Word's own line breaking.
"""
import json
import re
import subprocess
import sys

CM = 72 / 2.54
TOLERANCE_CM = 0.3
START = re.compile(r'^([0-9๐-๙]+\.|ตอนที่|อ่าน)')


def words_of(pdf):
    xml = subprocess.run(['pdftotext', '-bbox', pdf, '-'], capture_output=True, text=True, check=True).stdout
    pages = []
    for page in re.findall(r'<page [^>]*>(.*?)</page>', xml, re.S):
        pages.append([{**dict((k, float(v)) for k, v in re.findall(r'(\w+)="([\d.]+)"', attrs)), 'text': text}
                      for attrs, text in re.findall(r'<word ([^>]*)>(.*?)</word>', page)])
    return pages


def lines(words):
    """words grouped into lines by their top (pdftotext may join the two columns' lines into one)"""
    out = []
    for w in sorted(words, key=lambda w: (round(w['yMin'], 0), w['xMin'])):
        if out and abs(out[-1]['yMin'] - w['yMin']) < 2:
            out[-1]['text'] += ' ' + w['text']
            out[-1]['yMax'] = max(out[-1]['yMax'], w['yMax'])
        else:
            out.append({'xMin': w['xMin'], 'yMin': w['yMin'], 'yMax': w['yMax'], 'text': w['text']})
    return out


def columns(page, left, mid, bottom):
    """the lines of a page's question table, left column and right column, top to bottom"""
    body = [w for w in page if w['yMax'] <= bottom + 2]
    left_lines, right_lines = lines([w for w in body if w['xMin'] < mid]), lines([w for w in body if w['xMin'] >= mid])
    starts = [l for l in left_lines if abs(l['xMin'] - left) < 1.2 * CM and START.match(l['text'])]
    if not starts:
        return [], []
    top = min(l['yMin'] for l in starts) - 1
    return [l for l in left_lines if l['yMin'] >= top], [l for l in right_lines if l['yMin'] >= top]


def first_unit_height(lines):
    """from the top of a column to the top of its second question (or its last line)"""
    if not lines:
        return None
    top = lines[0]['yMin']
    seen_question = False
    end = lines[-1]['yMax']
    for l in lines:
        is_question = re.match(r'^[0-9๐-๙]+\.', l['text']) is not None
        if START.match(l['text']) and seen_question:
            end = l['yMin']  # the top of the next unit: this unit's spacing included
            break
        seen_question = seen_question or is_question
    return end - top


def main():
    pdf, left_cm, mid_cm, bottom_cm = sys.argv[1], *map(float, sys.argv[2:5])
    left, mid, bottom = left_cm * CM, mid_cm * CM, bottom_cm * CM
    pages = [columns(p, left, mid, bottom) for p in words_of(pdf)]
    order = [(i, c, col) for i, page in enumerate(pages) for c, col in enumerate(page)]
    report = []
    for k, (i, c, col) in enumerate(order[:-1]):
        if i == len(pages) - 1:
            break  # the last page ends where its questions end
        nxt = next((n for (_, _, n) in order[k + 1:] if n), None)
        gap = (bottom - col[-1]['yMax']) / CM if col else None
        need = first_unit_height(nxt) / CM if nxt else None
        report.append({'page': i + 1, 'column': 'left' if c == 0 else 'right', 'gapCm': round(gap, 2) if gap is not None else None,
                       'nextCm': round(need, 2) if need is not None else None, 'needless': bool(gap is not None and need is not None and gap >= need + TOLERANCE_CM)})
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
