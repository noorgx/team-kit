"""Writes docs/diagrams/architecture.drawio (9 pages). Run: python scripts/generate_diagrams.py
Export: draw.io -x -f png -p <page, from 1> -o docs/diagrams/<n>.png docs/diagrams/architecture.drawio
"""

import pathlib
from xml.sax.saxutils import escape

OUT = pathlib.Path(__file__).resolve().parent.parent / "docs" / "diagrams" / "architecture.drawio"

# One color meaning on every page
OURS = "#1971C2"  # built in this repo
EXT = "#E8590C"  # outside systems and people's tools
DATA = "#2B8A3E"  # data stores, queues, caches
INFRA = "#495057"  # hosting, CI, network
RED = "#C92A2A"  # failure path
GREY = "#868E96"
FILL = {OURS: "#E7F5FF", EXT: "#FFF4E6", DATA: "#EBFBEE", INFRA: "#F1F3F5", RED: "#FFF5F5"}

# AWS architecture icon colors (official categories)
AWS_COMPUTE = "#ED7100"
AWS_DB = "#C925D1"
AWS_STORAGE = "#7AA116"
AWS_NET = "#8C4FFF"
AWS_SEC = "#DD344C"
AWS_MGMT = "#E7157B"
AWS_APP = "#E7157B"


class Page:
    def __init__(self, key, name, w=1500, h=900):
        self.key, self.name, self.w, self.h = key, name, w, h
        self.cells, self.n = [], 1

    def id(self):
        self.n += 1
        return f"{self.key}{self.n}"

    def add(self, style, value="", x=0, y=0, w=120, h=60, parent="1", edge=False, src=None, tgt=None, points=None):
        cid = self.id()
        a = f'id="{cid}" value="{escape(value, {chr(34): "&quot;"})}" style="{style}" parent="{parent}"'
        if edge:
            a += ' edge="1"' + (f' source="{src}"' if src else "") + (f' target="{tgt}"' if tgt else "")
            pts = ""
            if points:
                pts = '<Array as="points">' + "".join(f'<mxPoint x="{px}" y="{py}"/>' for px, py in points) + "</Array>"
            geo = f'<mxGeometry relative="1" as="geometry">{pts}</mxGeometry>'
        else:
            a += ' vertex="1"'
            geo = f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/>'
        self.cells.append(f"<mxCell {a}>{geo}</mxCell>")
        return cid

    def title(self, text, sub=""):
        self.add("text;html=1;fontSize=20;fontStyle=1;align=left;verticalAlign=middle;", text, 40, 16, 1000, 32)
        if sub:
            self.add(
                "text;html=1;fontSize=12;fontColor=#495057;align=left;verticalAlign=middle;", sub, 40, 46, 1300, 22
            )

    def box(self, label, x, y, w, h, color, bold=False, size=12):
        return self.add(
            f"rounded=1;arcSize=8;html=1;whiteSpace=wrap;fillColor={FILL.get(color, '#FFFFFF')};strokeColor={color};"
            f"strokeWidth=1.5;fontSize={size};{'fontStyle=1;' if bold else ''}",
            label,
            x,
            y,
            w,
            h,
        )

    def db(self, label, x, y, w=120, h=74, color=DATA):
        return self.add(
            f"shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=10;html=1;whiteSpace=wrap;fillColor={FILL[color]};"
            f"strokeColor={color};strokeWidth=1.5;fontSize=11;",
            label,
            x,
            y,
            w,
            h,
        )

    def queue(self, label, x, y, w=150, h=48):
        return self.add(
            f"shape=mxgraph.basic.layered_rect;dx=8;html=1;whiteSpace=wrap;fillColor={FILL[DATA]};strokeColor={DATA};"
            "strokeWidth=1.5;fontSize=11;",
            label,
            x,
            y,
            w,
            h,
        )

    def redis(self, label, x, y, size=54):
        # Official Redis logo shape from the draw.io "mscae" / "cisco" set is not stable; use the AWS ElastiCache icon.
        return self.aws("elasticache_for_redis", label, x, y, AWS_DB, size)

    def group(self, label, x, y, w, h, color, dashed=True):
        return self.add(
            f"rounded=1;arcSize=3;html=1;fillColor=none;{'dashed=1;' if dashed else ''}strokeColor={color};strokeWidth=2;"
            f"verticalAlign=top;align=left;spacingLeft=10;spacingTop=4;fontStyle=1;fontColor={color};fontSize=12;",
            label,
            x,
            y,
            w,
            h,
        )

    def aws_group(self, kind, label, x, y, w, h, stroke, dashed=False):
        icons = {
            "cloud": "group_aws_cloud_alt",
            "region": "group_region",
            "vpc": "group_vpc2",
            "public": "group_security_group",
            "private": "group_security_group",
            "az": None,
        }
        icon = icons.get(kind)
        style = (
            f"points=[];outlineConnect=0;html=1;whiteSpace=wrap;fontSize=12;fontStyle=1;container=1;collapsible=0;"
            f"recursiveResize=0;shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.{icon};strokeColor={stroke};fillColor=none;"
            f"verticalAlign=top;align=left;spacingLeft=30;fontColor={stroke};{'dashed=1;' if dashed else 'dashed=0;'}"
            if icon
            else f"rounded=0;html=1;fillColor=none;dashed=1;strokeColor={stroke};verticalAlign=top;align=center;fontColor={stroke};fontSize=12;fontStyle=1;"
        )
        return self.add(style, label, x, y, w, h)

    def aws(self, res, label, x, y, color, size=54):
        return self.add(
            f"sketch=0;outlineConnect=0;fontColor=#232F3E;gradientColor=none;fillColor={color};strokeColor=#ffffff;dashed=0;"
            f"verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=11;fontStyle=0;aspect=fixed;"
            f"shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.{res};labelBackgroundColor=#FFFFFF;",
            label,
            x,
            y,
            size,
            size,
        )

    def person(self, label, x, y):
        return self.add(
            "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fontSize=12;"
            "strokeColor=#343A40;fillColor=#FFFFFF;",
            label,
            x,
            y,
            30,
            56,
        )

    def arrow(self, s, t, label="", color=GREY, dashed=False, points=None, both=False):
        return self.add(
            f"edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor={color};strokeWidth=1.5;"
            f"fontSize=10;labelBackgroundColor=#FFFFFF;{'dashed=1;' if dashed else ''}{'startArrow=block;startFill=1;' if both else ''}",
            label,
            edge=True,
            src=s,
            tgt=t,
            points=points,
        )

    def line(self, s, t, label=""):
        return self.add(
            f"endArrow=none;html=1;strokeColor={GREY};fontSize=10;labelBackgroundColor=#FFFFFF;",
            label,
            edge=True,
            src=s,
            tgt=t,
        )

    def text(self, label, x, y, w=300, h=24, size=11, bold=False, color="#212529", align="left"):
        return self.add(
            f"text;html=1;whiteSpace=wrap;align={align};verticalAlign=middle;fontSize={size};fontColor={color};"
            f"{'fontStyle=1;' if bold else ''}",
            label,
            x,
            y,
            w,
            h,
        )

    def legend(self, x, y):
        self.text("Legend", x, y, 120, 20, 12, True)
        for i, (c, t) in enumerate(
            [
                (OURS, "Built in this repo"),
                (EXT, "Outside system / user tool"),
                (DATA, "Data store / queue / cache"),
                (INFRA, "Hosting / CI / network"),
                (RED, "Failure path"),
            ]
        ):
            self.add(
                f"rounded=1;html=1;fillColor={FILL[c]};strokeColor={c};strokeWidth=1.5;", "", x, y + 26 + i * 22, 16, 14
            )
            self.text(t, x + 24, y + 21 + i * 22, 190, 22, 11)

    def table(self, title, fields, x, y, color=DATA, w=240):
        h = 26 + 16 * len(fields)
        cid = self.add(
            f"swimlane;fontStyle=1;startSize=26;fillColor={FILL.get(color, '#fff')};strokeColor={color};html=1;fontSize=12;",
            title,
            x,
            y,
            w,
            h,
        )
        self.add(
            "text;html=1;align=left;verticalAlign=top;spacingLeft=6;fontSize=10;whiteSpace=wrap;",
            "<br>".join(fields),
            0,
            26,
            w,
            h - 26,
            parent=cid,
        )
        return cid

    def az(self, path, label, x, y, size=50):
        return self.add(
            f"image;aspect=fixed;html=1;points=[];align=center;fontSize=11;image=img/lib/azure2/{path}.svg;"
            "verticalLabelPosition=bottom;verticalAlign=top;labelBackgroundColor=#FFFFFF;",
            label,
            x,
            y,
            size,
            size,
        )

    def phone(self, label, x, y, color=OURS):
        return self.add(
            f"shape=mxgraph.android.phone2;strokeWidth=2;html=1;fillColor={FILL[color]};strokeColor={color};"
            "verticalLabelPosition=bottom;verticalAlign=top;fontSize=11;whiteSpace=wrap;",
            label,
            x,
            y,
            50,
            90,
        )

    def state(self, label, x, y, color=OURS, w=150, h=50):
        return self.add(
            f"rounded=1;arcSize=30;html=1;whiteSpace=wrap;fillColor={FILL[color]};strokeColor={color};fontSize=11;",
            label,
            x,
            y,
            w,
            h,
        )

    def dot(self, x, y):
        return self.add("ellipse;html=1;fillColor=#212529;strokeColor=none;", "", x, y, 20, 20)

    def xml(self):
        edges = [c for c in self.cells if 'edge="1"' in c]
        others = [c for c in self.cells if 'edge="1"' not in c]
        body = '<mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(edges + others)
        return (
            f'<diagram id="{self.key}" name="{escape(self.name)}"><mxGraphModel dx="{self.w}" dy="{self.h}" grid="1" gridSize="10" '
            f'guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{self.w}" '
            f'pageHeight="{self.h}" math="0" shadow="0"><root>{body}</root></mxGraphModel></diagram>'
        )


pages = []


def msg(p, xs, a, b, label, y, color="#212529"):
    p.add(
        f"endArrow=block;endFill=1;html=1;strokeColor={color};fontSize=10;labelBackgroundColor=#FFFFFF;verticalAlign=bottom;fontColor={color};",
        label,
        edge=True,
    )
    p.cells[-1] = p.cells[-1].replace(
        '<mxGeometry relative="1" as="geometry"></mxGeometry>',
        f'<mxGeometry relative="1" as="geometry"><mxPoint x="{xs[a]}" y="{y}" as="sourcePoint"/><mxPoint x="{xs[b]}" y="{y}" as="targetPoint"/></mxGeometry>'
        if a != b
        # A call to itself: a short loop to the right of the lifeline.
        else f'<mxGeometry relative="1" as="geometry"><mxPoint x="{xs[a]}" y="{y - 8}" as="sourcePoint"/><mxPoint x="{xs[a]}" y="{y + 8}" as="targetPoint"/>'
        f'<Array as="points"><mxPoint x="{xs[a] + 40}" y="{y - 8}"/><mxPoint x="{xs[a] + 40}" y="{y + 8}"/></Array></mxGeometry>',
    )


def lifelines(p, cols, top=90, gap=270, x0=60, height=780):
    xs = []
    for i, (n, c) in enumerate(cols):
        x = x0 + i * gap
        xs.append(x + 90)
        p.box(f"<b>{n}</b>", x, top, 180, 40, c)
        p.add(
            f"line;strokeWidth=1;direction=south;html=1;dashed=1;strokeColor={GREY};", "", x + 89, top + 40, 2, height
        )
    return xs


# ---------- 1. Context ----------
p = Page("ctx", "1 System context", 1450, 720)
p.title("System context (C4 level 1)", "One versioned Claude Code setup for a whole team (open source, MIT)")
lead = p.person("Team lead<br>(owns the kit repo)", 60, 160)
dev = p.person("Developer", 60, 430)
kit = p.box("<b>Team Kit</b><br>profiles, installer, hook packs,<br>marketplace, evals, VS Code panel,<br>MCP servers", 420, 280, 340, 120, OURS)
cc = p.box("<b>Claude Code</b><br>reads ~/.claude, runs hooks,<br>plugins and MCP servers", 900, 130, 300, 70, EXT)
gh = p.box("<b>GitHub</b><br>kit repo, Actions, Releases;<br>API for the GitHub MCP server", 900, 260, 300, 70, EXT)
ji = p.box("<b>Jira Cloud</b><br>REST API v3", 900, 390, 300, 60, EXT)
pg = p.box("<b>Team databases</b><br>PostgreSQL (read-only role)", 900, 500, 300, 60, DATA)
p.arrow(lead, kit, "edits profiles, tags releases")
p.arrow(dev, kit, "teamkit install / update")
p.arrow(kit, cc, "writes config")
p.arrow(kit, gh, "releases, PRs")
p.arrow(kit, ji, "")
p.arrow(kit, pg, "")
p.legend(1230, 560)
pages.append(p)

# ---------- 2. Containers ----------
p = Page("cnt", "2 Containers", 1500, 860)
p.title("Containers (C4 level 2)", "Everything a developer runs locally, and where each piece is installed")
prof = p.box("<b>Profiles</b><br>team baseline + personal:<br>CLAUDE.md, rules, skills, agents,<br>output styles, settings, MCP", 60, 130, 270, 100, OURS)
packs = p.box("<b>Hook packs</b> (Node, no deps)<br>guard, evidence gate, style,<br>decisions, updater, sessions", 60, 290, 270, 90, OURS)
mkt = p.box("<b>Marketplace</b><br>.claude-plugin/marketplace.json<br>sources pinned by commit sha", 60, 440, 270, 80, OURS)
cli = p.box("<b>teamkit CLI</b> (TypeScript)<br>plan, install, status, export,<br>update, schedule, scan, bundle", 440, 250, 280, 100, OURS)
cfg = p.db("~/.claude (or CLAUDE_CONFIG_DIR)<br>settings, CLAUDE.md, skills...<br>.teamkit/manifest, backups", 820, 230, 260, 130)
cc = p.box("<b>Claude Code</b>", 1160, 265, 240, 60, EXT)
mcp1 = p.box("<b>Postgres MCP</b> (Rust, rmcp)<br>read-only, row cap, timeout", 1160, 430, 260, 60, OURS)
mcp2 = p.box("<b>GitHub + Jira MCP</b> (TypeScript)<br>writes opt-in", 1160, 540, 260, 60, OURS)
ev = p.box("<b>Evals</b><br>parallel attempts, isolated repos,<br>pass@k, cost, scope, evidence", 440, 470, 280, 80, OURS)
vs = p.box("<b>VS Code panel</b><br>sessions from the sessions pack", 820, 470, 260, 60, OURS)
rel = p.box("<b>GitHub Releases</b><br>bundle + SHA256SUMS,<br>binaries, .vsix", 1160, 100, 240, 80, EXT)
p.arrow(prof, cli, "")
p.arrow(packs, cli, "")
p.arrow(packs, mkt, "same folders")
p.arrow(cli, cfg, "merge, copy, backup")
p.arrow(cfg, cc, "")
p.arrow(cc, mcp1, "stdio")
p.arrow(cc, mcp2, "stdio", points=[(1450, 295), (1450, 570)])
p.arrow(rel, cli, "update (checksum)", dashed=True, points=[(660, 140)])
p.arrow(cfg, vs, "session index", dashed=True)
p.legend(60, 640)
pages.append(p)

# ---------- 3. Deployment ----------
p = Page("dep", "3 Deployment", 1500, 780)
p.title("Deployment", "The kit repo and its CI on GitHub; installs on Windows, macOS and Linux machines")
g = p.group("GitHub", 40, 100, 600, 600, INFRA, dashed=False)
repo = p.box("<b>Kit repository</b><br>profiles, packs, cli, mcp, evals, vscode", 80, 150, 520, 70, OURS)
ci = p.box("<b>Actions: ci</b><br>3 OS: cli, packs, MCP, evals, VS Code tests;<br>Rust fmt + clippy + test; Postgres e2e;<br>plugin validate --strict; secret scan", 80, 270, 520, 100, INFRA)
relj = p.box("<b>Actions: release</b> (on v* tag)<br>pin marketplace sha, bundle, SHA256SUMS,<br>Rust binaries x3, .vsix", 80, 420, 520, 90, INFRA)
rels = p.box("<b>Releases</b>", 80, 570, 520, 60, DATA)
machines = []
for name, y in (("Windows laptop", 120), ("macOS laptop", 330), ("Linux workstation", 540)):
    p.group(name, 760, y, 660, 180, INFRA)
    machines.append(p.box("teamkit CLI + ~/.claude<br>hooks, skills, settings", 790, y + 40, 280, 60, OURS))
    p.box({"Windows laptop": "Task Scheduler: hourly update", "macOS laptop": "launchd agent: hourly update", "Linux workstation": "systemd user timer: hourly"}[name], 1100, y + 40, 290, 60, INFRA)
    p.box("Claude Code + MCP servers", 790, y + 115, 280, 45, EXT)
p.arrow(repo, ci, "push / PR")
p.arrow(repo, relj, "tag", points=[(620, 185), (620, 465)])
p.arrow(relj, rels, "")
for i, m in enumerate(machines):
    p.arrow(rels, m, "hourly update" if i == 0 else "", dashed=True, points=[(690, 600), (690, 190 + i * 210)])

pages.append(p)

# ---------- 4. Data flow ----------
p = Page("df", "4 Data flow", 1500, 700)
p.title("Data flow", "teamkit install: from profiles to a running session")
nodes = [("team profile<br>+ personal profile", OURS), ("layer: merge settings,<br>CLAUDE.md blocks, files", OURS), ("packs: copy scripts,<br>hooks with absolute paths", OURS), ("compare with manifest:<br>new, changed, unchanged, conflict", OURS), ("backup replaced files", DATA),
         ("write files", DATA), ("manifest: hashes,<br>version, profile", DATA), ("MCP: claude mcp add<br>--scope user (printed)", EXT), ("Claude Code session:<br>rules, skills, hooks", EXT), ("sessions index -><br>VS Code panel", OURS)]
ids = []
for i, (lbl, c) in enumerate(nodes):
    ids.append(p.box(lbl, 40 + (i % 5) * 285, 140 if i < 5 else 380, 200, 70, c))
for a, b, lbl in [(0, 1, ""), (1, 2, ""), (2, 3, ""), (3, 4, "update"), (4, 5, ""), (5, 6, ""), (6, 7, ""), (7, 8, ""), (8, 9, "hook events")]:
    p.arrow(ids[a], ids[b], lbl)
pages.append(p)

# ---------- 5. Sequence ----------
p = Page("seq", "5 Sequence: update", 1600, 900)
p.title("Sequence: an hourly update (failure paths in red)", "")
cols = [("Scheduler / session hook", INFRA), ("teamkit CLI", OURS), ("GitHub Releases", EXT), ("~/.claude", DATA), ("Developer", EXT)]
xs = lifelines(p, cols, gap=290, height=780)
y = 160
for a, b, t, c in [
    (0, 1, "teamkit update --quiet (hourly)", "#212529"),
    (1, 2, "GET releases/latest", "#212529"),
    (2, 1, "v0.2.0, bundle + SHA256SUMS", "#212529"),
    (1, 1, "0.2.0 newer than installed 0.1.0", "#212529"),
    (1, 2, "download bundle and sums", "#212529"),
    (1, 1, "sha256 differs: refuse, install nothing", RED),
    (1, 3, "unpack to .teamkit/releases/0.2.0", "#212529"),
    (1, 3, "install: backup, write, manifest", "#212529"),
    (3, 1, "file edited locally: conflict, kept", RED),
    (0, 4, "next session: updater hook says 0.2.0 installed or available", "#212529"),
    (4, 1, "teamkit export: edits back to the kit (secret scan)", "#212529"),
]:
    msg(p, xs, a, b, t, y, c)
    y += 60
pages.append(p)

# ---------- 6. Use cases ----------
p = Page("uc", "6 Use cases", 1300, 760)
p.title("Use cases", "")
p.group("Team Kit", 330, 90, 620, 630, OURS, dashed=False)
u1 = p.person("Team lead", 120, 220)
u2 = p.person("Developer", 120, 500)
ucs = ["Change the team baseline, tag a release", "Pin marketplace plugins to a commit", "Compare setups with parallel evals", "Install or update the kit (dry run first)", "Keep personal extras on top", "Send local edits back for review", "See and resume sessions in VS Code", "Query Postgres, GitHub, Jira from Claude"]
uid = [p.add("ellipse;html=1;whiteSpace=wrap;fillColor=#E7F5FF;strokeColor=#1971C2;fontSize=11;", t, 470, 115 + i * 74, 300, 50) for i, t in enumerate(ucs)]
for a, i in [(u1, 0), (u1, 1), (u1, 2), (u2, 3), (u2, 4), (u2, 5), (u2, 6), (u2, 7)]:
    p.line(a, uid[i])
pages.append(p)

# ---------- 7. Modules ----------
p = Page("mod", "7 Modules", 1500, 720)
p.title("Modules", "")
mods = [("cli/src", "profiles (layer, merge), install (plan, apply,<br>status, export), release, schedule,<br>marketplace, secrets"), ("packs/*", "guard, evidence-gate, style, decisions,<br>updater, sessions: plugin.json,<br>hooks.json, scripts"), ("mcp/postgres-rs", "guard (statement check), main<br>(rmcp tools, read-only transaction)"),
        ("mcp/servers-ts", "github, jira, http (retry, errors)"), ("evals", "run (parallel, isolated repos),<br>score (pass@k, scope, evidence)"), ("vscode", "sessions (read index, render),<br>extension (panel, resume)")]
for i, (n_, d) in enumerate(mods):
    p.box(f"<b>{n_}</b><br>{d}", 60 + (i % 3) * 460, 130 + (i // 3) * 150, 420, 100, OURS)
p.box("<b>profiles/team</b>, <b>profiles/personal/*</b>: the content a team edits", 60, 470, 880, 60, INFRA)
p.box("<b>.github/workflows</b>: ci, release", 980, 470, 420, 60, INFRA)
pages.append(p)

# ---------- 8. Data model ----------
p = Page("erd", "8 Data model", 1500, 720)
p.title("Data model (files, no database)", "What the kit writes and reads")
mf = p.table(".teamkit/manifest.json", ["version, repo, personal", "installedAt", "files: path -> sha256"], 60, 120, w=280)
bk = p.table(".teamkit/backups/<time>/", ["copies of replaced files,", "same relative paths"], 60, 330, w=280)
lt = p.table(".teamkit/latest.json", ["tag, checkedAt (hourly cache)"], 60, 500, w=280)
tk = p.table("profiles/team/teamkit.json", ["name, version", "packs[]", "locked[] (settings keys, paths)", "release.repo"], 460, 120, w=300)
bd = p.table("release: teamkit-<v>.json", ["name, version", "files: path -> base64", "+ SHA256SUMS"], 460, 360, w=300)
mk = p.table(".claude-plugin/marketplace.json", ["name, owner", "plugins[]: name, source", "source: git-subdir, url,", "path, ref, sha (40 hex)"], 880, 120, w=300)
ss = p.table("teamkit/sessions/<id>.jsonl", ["t, event (SessionStart,", "UserPromptSubmit, Stop, SessionEnd)", "cwd, prompt (300 chars),", "reply (300 chars), model"], 880, 380, w=320)
p.arrow(mf, tk, "version from")
p.arrow(bd, tk, "contains")
p.arrow(mk, tk, "repo from", points=[(820, 180)])
pages.append(p)

# ---------- 9. State machines ----------
p = Page("sm", "9 State machines", 1500, 680)
p.title("A managed file (top) and an update (bottom)", "")
d0 = p.dot(40, 165)
nw = p.state("not installed", 90, 150, OURS)
cl = p.state("clean (hash = manifest)", 320, 150, DATA)
md = p.state("modified locally", 580, 90)
cf = p.state("conflict: kept,<br>reported", 840, 90, RED)
up = p.state("updated (backup first)", 580, 220)
p.arrow(d0, nw, "")
p.arrow(nw, cl, "install")
p.arrow(cl, md, "user edits", points=[(500, 115)])
p.arrow(md, cf, "kit changed it too", color=RED)
p.arrow(cf, cl, "--force or export", dashed=True, points=[(915, 60), (395, 60)])
p.arrow(cl, up, "kit changed it", points=[(500, 245)])
p.arrow(up, cl, "", dashed=True, points=[(655, 300), (395, 300)])
e0 = p.dot(40, 465)
ck = p.state("check latest", 90, 450)
cu = p.state("current", 330, 380, DATA)
dl = p.state("download + verify", 330, 500)
rf = p.state("refused<br>(checksum)", 590, 560, RED)
ins = p.state("installed", 590, 450, DATA)
p.arrow(e0, ck, "hourly")
p.arrow(ck, cu, "same version")
p.arrow(ck, dl, "newer")
p.arrow(dl, ins, "hash matches")
p.arrow(dl, rf, "hash differs", color=RED)
pages.append(p)

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text('<mxfile host="generate_diagrams.py">' + "".join(pg.xml() for pg in pages) + "</mxfile>\n", encoding="utf-8")
print(f"{OUT}: {len(pages)} pages")
