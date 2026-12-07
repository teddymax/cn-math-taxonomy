#!/usr/bin/env python3
"""校验 data/patterns.json：横向思维模式切片的年级边界与引用完整性（仅标准库）。

不修改任何数据文件。用法：python3 scripts/check_patterns.py
"""
import json
import os
import sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATTERNS = os.path.join(ROOT, "data", "patterns.json")
TOPICS = os.path.join(ROOT, "data", "topics.json")
DEPS = os.path.join(ROOT, "data", "dependencies.json")

errors = []


def err(msg):
    errors.append(msg)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def main():
    if not os.path.exists(PATTERNS):
        err("缺少 data/patterns.json")
        print("patterns：FAIL")
        for e in errors:
            print("  ERROR:", e)
        return 1

    p = load(PATTERNS)
    topics = {x["id"]: x for x in load(TOPICS)}
    deps = load(DEPS)

    if p.get("schemaVersion") != "1.0":
        err("schemaVersion 应为 '1.0'，实际为 %r" % p.get("schemaVersion"))
    if not p.get("id") or not p.get("name"):
        err("父模式缺少 id 或 name")

    slices = p.get("slices") or []
    if not slices:
        err("slices 为空")

    pred = defaultdict(list)
    for e in deps:
        pred[e["topicId"]].append(e["prerequisiteId"])

    def ancestors(tid):
        seen = set()
        stack = list(pred.get(tid, []))
        while stack:
            u = stack.pop()
            if u in seen:
                continue
            seen.add(u)
            stack.extend(pred.get(u, []))
        return seen

    slice_ids = set()
    total_topics = set()
    total_connections = 0

    for s in slices:
        sid = s.get("id", "<unnamed>")
        if sid in slice_ids:
            err("重复 slice id: %s" % sid)
        slice_ids.add(sid)

        grade = s.get("grade")
        prereq_grade = s.get("prerequisiteGrade")
        if not isinstance(grade, int):
            err("%s grade 非整数" % sid)
            continue
        if prereq_grade != grade:
            err("%s prerequisiteGrade=%r 与 grade=%r 不一致" % (sid, prereq_grade, grade))
        if s.get("parentId") != p.get("id"):
            err("%s parentId 未指向父模式" % sid)

        tids = s.get("topicIds") or []
        if not tids:
            err("%s topicIds 为空" % sid)
        if len(tids) != len(set(tids)):
            err("%s topicIds 有重复" % sid)
        total_topics.update(tids)

        for tid in tids:
            if tid not in topics:
                err("%s 引用了不存在的知识点 %s" % (sid, tid))
                continue
            t = topics[tid]
            if t.get("subject"):
                err("%s 引用了非数学知识点 %s（subject=%s）" % (sid, tid, t["subject"]))
            if t.get("grade", 0) > grade:
                err("%s 的点 %s 年级 %s 超过切片年级 %s" % (sid, tid, t.get("grade"), grade))
            for a in ancestors(tid):
                if a not in topics:
                    err("%s 的点 %s 有未知先修 %s" % (sid, tid, a))
                elif topics[a].get("grade", 0) > grade:
                    err("%s 的点 %s 的先修 %s 年级 %s 越界" % (
                        sid, tid, a, topics[a].get("grade")))

        tidset = set(tids)
        for cluster in s.get("clusters") or []:
            for tid in cluster.get("topicIds") or []:
                if tid not in tidset:
                    err("%s 的 cluster %s 含切片外点 %s" % (
                        sid, cluster.get("id", "<unnamed>"), tid))

        for c in s.get("connections") or []:
            total_connections += 1
            for end in ("from", "to"):
                tid = c.get(end)
                if tid not in tidset:
                    err("%s 的 connection 含切片外点 %s（%s）" % (sid, tid, end))
            if not c.get("relation") or not c.get("move"):
                err("%s 有 connection 缺少 relation 或 move" % sid)

    for pr in p.get("progression") or []:
        a, b = pr.get("from"), pr.get("to")
        if a not in slice_ids or b not in slice_ids:
            err("progression 引用不存在的 slice: %s -> %s" % (a, b))
            continue
        ga = next(s["grade"] for s in slices if s["id"] == a)
        gb = next(s["grade"] for s in slices if s["id"] == b)
        if gb <= ga:
            err("progression 未从低年级指向高年级: %s(%s) -> %s(%s)" % (a, ga, b, gb))

    print("patterns：父子模式 1 个，年级切片 %d 个，切片内知识点 %d 个，横向连接 %d 条" % (
        len(slices), len(total_topics), total_connections))
    if errors:
        print("patterns：FAIL（%d 项）" % len(errors))
        for e in errors:
            print("  ERROR:", e)
        return 1
    print("patterns：PASS（年级边界、先修越界、引用完整性均通过）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
