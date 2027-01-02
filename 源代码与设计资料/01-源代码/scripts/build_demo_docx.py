#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成《演示流程与答辩脚本》Word 文档（供现场演示 / 答辩使用）。
用法（使用 DSH 自带 Python / python-docx）：
    python scripts/build_demo_docx.py
输出：docs/演示流程与答辩脚本.docx
"""
import os
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
IMAGES = DOCS / "images"
OUT = Path(os.environ.get("DEMO_DOCX_OUT", str(DOCS / "演示流程与答辩脚本.docx")))

BODY_FONT = "微软雅黑"
MONO_FONT = "Consolas"
NAVY = RGBColor(0x0B, 0x30, 0x5B)
BLUE = RGBColor(0x0E, 0x74, 0x90)
GRAY = RGBColor(0x59, 0x6B, 0x7E)
DARK = RGBColor(0x1F, 0x2A, 0x37)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)

# ----------------------------------------------------------------------------
# 基础工具
# ----------------------------------------------------------------------------

def _set_rfonts(run, ascii_name, east_name):
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:ascii"), ascii_name)
    rfonts.set(qn("w:hAnsi"), ascii_name)
    rfonts.set(qn("w:eastAsia"), east_name)


def set_font(run, size=10.5, bold=False, color=DARK, italic=False, mono=False):
    run.font.name = MONO_FONT if mono else BODY_FONT
    _set_rfonts(run, MONO_FONT if mono else BODY_FONT, BODY_FONT)
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color
    return run


def shade_cell(cell, hex_fill):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    tcpr.append(shd)


def shade_par(par, hex_fill):
    ppr = par._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    ppr.append(shd)


def left_border(par, color="1F6FB2", size=18):
    ppr = par._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    left = OxmlElement("w:left")
    left.set(qn("w:val"), "single")
    left.set(qn("w:sz"), str(size))
    left.set(qn("w:space"), "8")
    left.set(qn("w:color"), color)
    pbdr.append(left)
    ppr.append(pbdr)


def add_md_runs(par, text, size=10.5, color=DARK, bold=False):
    """支持 **粗体** 与 `等宽` 行内格式。"""
    if not text:
        return
    import re

    for tk in re.split(r"(\*\*[^*]+\*\*|`[^`]+`)", text):
        if not tk:
            continue
        if tk.startswith("**") and tk.endswith("**"):
            set_font(par.add_run(tk[2:-2]), size=size, bold=True, color=color)
        elif tk.startswith("`") and tk.endswith("`"):
            set_font(par.add_run(tk[1:-1]), size=size - 0.5, bold=bold, color=color, mono=True)
        else:
            set_font(par.add_run(tk), size=size, bold=bold, color=color)


def para_spacing(par, before=0, after=4, line=1.35, indent=None):
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if indent is not None:
        pf.left_indent = Cm(indent)
    return par


def add_field(par, instr, placeholder="1"):
    run = par.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    text = OxmlElement("w:instrText")
    text.set(qn("xml:space"), "preserve")
    text.text = f" {instr} "
    sep = OxmlElement("w:fldChar")
    sep.set(qn("w:fldCharType"), "separate")
    value = OxmlElement("w:t")
    value.text = placeholder
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(begin)
    run._r.append(text)
    run._r.append(sep)
    run._r.append(value)
    run._r.append(end)
    return run


# ----------------------------------------------------------------------------
# 文档骨架
# ----------------------------------------------------------------------------

doc = Document()

section = doc.sections[0]
section.page_width = Cm(21)
section.page_height = Cm(29.7)
section.top_margin = Cm(2.0)
section.bottom_margin = Cm(1.9)
section.left_margin = Cm(2.15)
section.right_margin = Cm(2.15)
section.header_distance = Cm(1.0)
section.footer_distance = Cm(0.9)

normal = doc.styles["Normal"]
normal.font.name = BODY_FONT
normal.font.size = Pt(10.5)
normal.element.rPr.rFonts.set(qn("w:eastAsia"), BODY_FONT)

# 页眉
hp = section.header.paragraphs[0]
hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
set_font(hp.add_run("虚拟机房网络配置教学系统（3D） · 演示流程与答辩脚本"), size=8.5, color=GRAY)
para_spacing(hp, after=0)

# 页脚（第 X 页）
fp = section.footer.paragraphs[0]
fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
set_font(fp.add_run("演示流程与答辩脚本 · 第 "), size=8.5, color=GRAY)
fr = add_field(fp, "PAGE")
for r in fp.runs:
    set_font(r, size=8.5, color=GRAY)
set_font(fp.add_run(" 页"), size=8.5, color=GRAY)


def h1(text):
    p = doc.add_paragraph()
    para_spacing(p, before=12, after=6, line=1.2)
    set_font(p.add_run(text), size=15, bold=True, color=NAVY)
    ppr = p._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "10")
    bottom.set(qn("w:space"), "3")
    bottom.set(qn("w:color"), "1F6FB2")
    pbdr.append(bottom)
    ppr.append(pbdr)
    return p


def h2(text):
    p = doc.add_paragraph()
    para_spacing(p, before=8, after=3, line=1.2)
    set_font(p.add_run(text), size=12, bold=True, color=BLUE)
    return p


def body(text, after=4):
    p = doc.add_paragraph()
    para_spacing(p, after=after)
    add_md_runs(p, text)
    return p


def bullet(text, level=0):
    p = doc.add_paragraph()
    para_spacing(p, after=2, line=1.32, indent=0.55 + 0.55 * level)
    p.paragraph_format.first_line_indent = Cm(-0.35)
    set_font(p.add_run("• "), color=BLUE, bold=True)
    add_md_runs(p, text)
    return p


def step(n, text):
    p = doc.add_paragraph()
    para_spacing(p, after=2.5, line=1.32, indent=0.55)
    p.paragraph_format.first_line_indent = Cm(-0.55)
    set_font(p.add_run(f"{n}. "), bold=True, color=BLUE)
    add_md_runs(p, text)
    return p


def quote(text, label="话术"):
    p = doc.add_paragraph()
    para_spacing(p, before=3, after=6, line=1.32, indent=0.35)
    p.paragraph_format.right_indent = Cm(0.2)
    shade_par(p, "EEF5FB")
    left_border(p, "1F6FB2", 18)
    set_font(p.add_run(f"{label}："), bold=True, color=NAVY)
    add_md_runs(p, text)
    return p


def add_table(headers, rows, widths, font_size=9.2, header_fill="0B305B"):
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    # 表格总宽
    tblpr = table._tbl.tblPr
    tblw = OxmlElement("w:tblW")
    tblw.set(qn("w:w"), str(int(sum(widths) * 567)))
    tblw.set(qn("w:type"), "dxa")
    tblpr.append(tblw)

    hdr = table.rows[0]
    trpr = hdr._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    trpr.append(th)
    for i, htext in enumerate(headers):
        cell = hdr.cells[i]
        cell.width = Cm(widths[i])
        shade_cell(cell, header_fill)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        para_spacing(p, after=1, line=1.2)
        set_font(p.add_run(htext), size=font_size, bold=True, color=WHITE)

    for row in rows:
        new_row = table.add_row()
        trpr2 = new_row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        cs.set(qn("w:val"), "true")
        trpr2.append(cs)
        cells = new_row.cells
        for i, val in enumerate(row):
            cells[i].width = Cm(widths[i])
            p = cells[i].paragraphs[0]
            para_spacing(p, after=1, line=1.25)
            add_md_runs(p, val, size=font_size)
    # 表格后留白
    sp = doc.add_paragraph()
    para_spacing(sp, after=2, line=1.0)
    return table


# ----------------------------------------------------------------------------
# 封面
# ----------------------------------------------------------------------------

p = doc.add_paragraph()
para_spacing(p, before=28, after=4)
set_font(p.add_run("演示流程与答辩脚本"), size=25, bold=True, color=NAVY)

p = doc.add_paragraph()
para_spacing(p, after=10)
set_font(p.add_run("虚拟机房网络配置教学系统（3D）"), size=15, bold=True, color=BLUE)

p = doc.add_paragraph()
para_spacing(p, after=14)
set_font(p.add_run("《VR 教育小应用》课程作品 · 现场演示与答辩准备"), size=10.5, color=GRAY)

add_table(
    ["项目", "内容"],
    [
        ["在线演示", "https://tracer-vr.wwyl-room.cn/（HTTPS，电脑 / 平板 / 手机均可打开）"],
        ["离线演示", "release/虚拟机房网络配置教学系统-3D.html（单文件约 804 KB，断网双击可用）"],
        ["建议时长", "15 分钟标准版；时间紧张时用 10 分钟精简版（第五节）"],
        ["演示环境", "电脑 Edge / Chrome（建议 F11 全屏）；可选手机或平板展示移动端"],
        ["演示主线", "任务 3 完整闭环（核心）→ 任务 4 / 5 / 6 递进 → 终端 / 测验 / 实验报告 → 特色收尾"],
    ],
    [2.6, 14.1],
    font_size=9.6,
)

quote(
    "本作品对应《VR 教育小应用》课程作业。受条件所限不做 VR 头显，改用 Web 3D 把“可演示、可交互、能体现教学设计”做扎实；"
    "核心是一套可解释的网络连通性判定引擎：**配对了就通，配错了不通，并且说得清原因**。单文件离线运行，电脑、平板、手机打开即用。",
    label="开场定位",
)

# 封面后分页
from docx.enum.text import WD_BREAK  # noqa: E402

p2 = doc.add_paragraph()
para_spacing(p2, after=0)
p2.add_run().add_break(WD_BREAK.PAGE)

# ----------------------------------------------------------------------------
# 一、演示前准备
# ----------------------------------------------------------------------------

h1("一、演示前准备（2 分钟）")
bullet("用**新窗口或无痕窗口**打开 https://tracer-vr.wwyl-room.cn/ ，按 **F11 全屏**。若沿用旧窗口，先在任务 3 点“重置本关”确认，恢复初始状态（避免上次的连线、配置与统计干扰）。")
bullet("备用方案：断网或网络不稳时，直接打开离线文件 **release/虚拟机房网络配置教学系统-3D.html**，功能完全一致。")
bullet("确认默认场景为“**任务 3 · VLAN 隔离排查**”，左侧任务面板、右侧检查器、底部终端入口均正常显示；任务面板若被关闭，点顶栏“任务”打开。")
bullet("关闭系统通知与聊天软件提醒；准备一台手机 / 平板连同一 Wi-Fi，用于移动端展示（可选）。")
bullet("记住快捷键：`1` 选择模式、`2` 连线模式、`F` 聚焦选中设备、`0` 全景、`Esc` 取消 / 关闭弹窗。")
bullet("提前打开两份文档：《演示流程与答辩脚本》（本文件）与《作品文档》（教学设计 / 开发 / 部署 / AI 声明 / 分工）。")

# ----------------------------------------------------------------------------
# 二、时间分配
# ----------------------------------------------------------------------------

h1("二、时间分配（15 分钟标准版）")
add_table(
    ["时间", "环节", "时长", "内容", "是否必演"],
    [
        ["0:00–0:40", "开场定位", "40 s", "作品定位、演示目标、单文件 / 在线地址", "必演"],
        ["0:40–1:40", "界面与教学设计", "1 min", "任务面板、3D 机房、检查器、终端；对应评分点", "必演"],
        ["1:40–5:30", "核心：任务 3 闭环", "4 min", "失败诊断 → 改 SW1 端口 VLAN → ping 通 → 通关弹窗", "必演"],
        ["5:30–7:00", "任务 1 / 任务 2", "1.5 min", "物理连线、IP/掩码、交换机二层转发（可跳过）", "可选"],
        ["7:00–10:00", "任务 4 跨网段路由", "3 min", "连线 + R1 接口地址 + PC0 ping 192.168.2.10", "推荐"],
        ["10:00–12:30", "任务 5 静态路由", "2.5 min", "去程 / 回程静态路由，说明“只配去程不通”", "推荐"],
        ["12:30–14:00", "任务 6 综合排障", "1.5 min", "网关、路由、VLAN 三处故障逐层修复", "时间允许"],
        ["14:00–15:00", "终端 / 测验 / 实验报告 / 收尾", "1 min", "类 IOS 终端、6 题测验解析、导出实验报告（薄弱点与波折）、特色与评分点总结", "必演"],
    ],
    [2.3, 4.5, 1.5, 6.2, 2.2],
    font_size=9.2,
)

# ----------------------------------------------------------------------------
# 三、核心演示：任务 3
# ----------------------------------------------------------------------------

h1("三、核心演示：任务 3 · VLAN 隔离排查（默认场景，4 分钟）")
body("初始状态：PC0（192.168.1.10/24）与 PC1（192.168.1.20/24）已连到 SW1，IP 已配好，但 SW1 的 Fa0/1 在 VLAN 10、Fa0/2 在 VLAN 20，因此 ping 不通。")
add_table(
    ["步骤", "操作", "预期结果", "讲解要点"],
    [
        [
            "1",
            "点 **PC0** → “连通性测试”输入 `192.168.1.20` → 点 **Ping**（或终端执行 `ping 192.168.1.20`）",
            "显示**不通**；报告给出失效阶段、原因（**VLAN 不一致：SW1 Fa0/1 在 VLAN 10、Fa0/2 在 VLAN 20**）、建议与诊断过程；步骤 1 自动打勾；诊断统计失败 +1",
            "物理通 ≠ 业务通；系统不是只给“通 / 不通”，而是分层解释原因",
        ],
        [
            "2",
            "点 **SW1** → 看右侧“端口 VLAN”表（或终端执行 `show vlan brief`）",
            "Fa0/1 = VLAN 10、Fa0/2 = VLAN 20；步骤 2 打勾",
            "二层广播域由 VLAN 划分，端口不在同一 VLAN 就不能二层互通",
        ],
        [
            "3",
            "把 **Fa0/2 的 20 改为 10** → 点“应用 VLAN 配置”",
            "配置生效并提示成功；步骤 3 打勾",
            "同一路径上的两个端口要在同一 VLAN",
        ],
        [
            "4",
            "再点 **PC0** → Ping `192.168.1.20`",
            "显示**连通**；3D 中请求 / 响应报文沿网线往返，PC1 屏幕回显；报告展示路径 PC0 → SW1 → PC1 与延迟 / TTL；步骤 4 打勾 → 弹出**通关弹窗**（4/4、知识点回顾、测试统计）",
            "引擎做双向检查（去程 + 回程）；演示“一次只改一处，再复测”的排障方法",
        ],
    ],
    [1.0, 4.4, 5.9, 5.4],
    font_size=9.0,
)
quote(
    "刚才我们看到的不是一段写死的动画，而是引擎按“物理链路 → 端口 VLAN → IP / 掩码 / 网关 → 路由 → 下一跳 → 回程”逐层判定后，给出的失败阶段、原因和执行建议；"
    "修好一处后再次 ping，判定结果与 3D 报文路径都会随之变化。",
    label="通关后过渡",
)
body("**手机 / 平板操作相同**：点设备 → 底部配置面板（顶部设备快切条可直接切到 SW1）→ 改 VLAN → 应用 → 切回 PC0 → Ping。")

# ----------------------------------------------------------------------------
# 四、其余环节
# ----------------------------------------------------------------------------

h1("四、其余环节逐步演示")

h2("4.1 任务 1 · 同网段直连（可选，约 40 秒）")
step(1, "场景下拉切到“任务 1 · 同网段直连”。")
step(2, "点“连线” → 依次点 **PC0 的 eth0**、**PC1 的 eth0** 完成直连。")
step(3, "点 PC0 配 `192.168.1.10 / 255.255.255.0`；点 PC1 配 `192.168.1.20 / 255.255.255.0`，分别应用配置。")
step(4, "点 PC0 → Ping `192.168.1.20` → 通。")
body("讲解：物理层连通 + IP 同网段 + 掩码一致，是通信的最小充分条件。")

h2("4.2 任务 2 · 经交换机连通（可选，约 40 秒）")
step(1, "切到任务 2（两台 PC 的 IP 已预置）。")
step(2, "连线：PC0 的 eth0 ↔ SW1 任一端口（推荐 Fa0/1）；PC1 的 eth0 ↔ SW1 任一端口（推荐 Fa0/2）。")
step(3, "点 PC0 → Ping `192.168.1.20` → 通（默认端口同属 VLAN 1）。")
body("讲解：交换机二层转发；同 VLAN 才能互通，为任务 3 的 VLAN 隔离做铺垫。")

h2("4.3 任务 4 · 跨网段路由（推荐，约 3 分钟）")
body("初始：PC0 `192.168.1.10/24` 网关 `.1`；PC1 `192.168.2.10/24` 网关 `.1`；线未接、R1 接口未配。")
step(1, "连线：PC0 eth0 ↔ SW1 任一端口；SW1 任一端口 ↔ **R1 的 G0/0**；PC1 eth0 ↔ SW2 任一端口；SW2 任一端口 ↔ **R1 的 G0/1**。")
step(2, "点 R1 → 接口 G0/0 填 `192.168.1.1 / 255.255.255.0`，G0/1 填 `192.168.2.1 / 255.255.255.0` → 应用接口配置。")
step(3, "点 PC0 → Ping `192.168.2.10` → 通；报告显示路径经过 R1 的 G0/0 → G0/1，PC1 回包能返回。")
body("可选教学点：**配 R1 之前先 ping 一次**，展示“默认网关地址无对应设备 / 无路由 / 回程不可达”等诊断，再配置并复测。讲解：路由器接口就是所连网段的默认网关；通信必须是双向的。")

h2("4.4 任务 5 · 静态路由互联（推荐，约 2.5 分钟）")
body("拓扑、接口与 PC 地址已配好，缺的是去程与回程静态路由。")
step(1, "点 PC0 → Ping `192.168.3.10` → 失败：**R1 没有去往 192.168.3.0/24 的路由**（诊断会区分去程与回程）。")
step(2, "点 R1 → “静态路由”：目标网段 `192.168.3.0`、掩码 `255.255.255.0`、下一跳 `10.0.0.2` → 添加。")
step(3, "再 Ping → 仍不通：**R2 缺少回程路由**（没有回到 192.168.1.0/24 的路由）。")
step(4, "点 R2 → “静态路由”：目标 `192.168.1.0`、掩码 `255.255.255.0`、下一跳 `10.0.0.1` → 添加。")
step(5, "再在 PC0 Ping `192.168.3.10` → 通；报告展示 R1 → 下一跳 10.0.0.2 → R2 → 直连 192.168.3.0/24 → PC1，回程同理。")
body("讲解：最长前缀匹配；下一跳必须可达；只配去程、不配回程仍然不通——这是学生最容易犯的错误。")

h2("4.5 任务 6 · 综合排障挑战（时间允许，约 1.5 分钟）")
body("三处故障同时存在，全程“**先读证据，再动手**”。")
step(1, "PC0 Ping `192.168.3.10` → 报告指出**网关地址无对应设备** → 点 PC0，把默认网关改回 `192.168.1.1` → 应用。")
step(2, "再 Ping → 新原因：**R1 没有到 192.168.3.0/24 的路由** → 点 R1 添加静态路由 `192.168.3.0 / 255.255.255.0 / 10.0.0.2`。")
step(3, "再 Ping → 新原因：**R2 无法把数据包送达下一跳 / SW2 端口 VLAN 不一致** → 点 SW2，把 **Fa0/2 的 VLAN 从 20 改回 1** → 应用。")
step(4, "再 Ping `192.168.3.10` → 通，通关。")
body("讲解：按“网关 → 路由 → VLAN”逐层定位，一次修一处、每步复测，对应职业素养“用证据说话”。")

h2("4.6 终端演示（约 20 秒）")
bullet("选中 **PC0** → 顶栏“终端” → `ipconfig`、`ping 192.168.1.20`。")
bullet("选中 **SW1** → `show vlan brief`；选中 **R1** → `show ip interface brief`、`show ip route`；任意设备 → `show interfaces status`、`help`、`clear`。")
bullet("支持上下键翻历史；按设计只有 PC 能执行 ping（交换机 / 路由器执行 ping 会提示不支持）。")
body("讲解：类 Cisco IOS 风格的命令训练，与实训室操作习惯衔接。")

h2("4.7 课后测验（约 40 秒）")
bullet("顶栏点“测验” → 6 道形成性评价题：子网、VLAN、网关、最长前缀匹配、掩码误配、网络安全规范。")
bullet("作答后提交 → 自动判分 + 逐题对错与解析；可点“再做一次”。")
body("讲解：即时反馈、形成性评价，对应教学设计中的评价环节。")

h2("4.8 实验报告演示（推荐，约 40 秒）")
bullet("前面任务 3 中我们故意先 ping 失败、又填错了一次 IP / 连错了一次线——这些**错误和失败都在记录里**。顶栏点“**报告**”。")
bullet("填写学生姓名 / 班级 / 小组 → “保存信息”；指出六项统计卡（记录步数、错误 / 失败、ping 连通 / 不通、完成任务、测验得分）。")
bullet("指向**薄弱知识点**：如“ping 失败 · VLAN 不一致”“测验答错 · VLAN 隔离”“操作 / 输入错误 · PC 地址 / 掩码 / 网关”，每条带次数、最近一次表现与建议。")
bullet("指向“**完整过程记录**”：红色条目是失败 / 错误并附原因码与建议，绿色是成功；由此能清楚看到“失败 → 修改 → 再测试 → 连通”的曲折过程。")
bullet("点“**导出实验报告 (HTML)**”→ 用浏览器打开报告 → 页首“打印 / 另存为 PDF”；也可“导出 JSON”。报告保存在本地浏览器，换设备前先导出。")
bullet("**手机 / 平板**：右上“⋯”→ 实验报告，同样能查看与导出。")
body("讲解：这就是过程性评价——不仅看学生做没做对，还能看到他在哪里卡住、错了几次、怎么改对的；教师可以按薄弱知识点分类做二次讲评或个别辅导。")

h2("4.9 自由实训与移动端（可选，约 20 秒）")
bullet("场景下拉到“**自由实训 · 双区域互联**”：左侧给出参考地址规划，学生可独立配置，也可故意配错观察诊断（沙盒）。")
bullet("**手机 / 平板**：打开同一地址，自动进入移动布局；点设备底部弹出配置面板（顶部可一键切换设备）；连线时点设备弹出大号端口选择器；更多菜单里有实验报告；已部署 HTTPS 并自动续期证书。")
bullet("说明：同一份单文件适配桌面 + 移动端，断网可用离线文件；移动端已用 390×844 触屏模拟 + 线上实测通关任务 3。")

h2("4.10 收尾话术（30 秒）")
quote(
    "对应评分点：教学设计 40%——6 个递进任务 + 自由实训 + 课后测验，2 课时安排与形成性评价（实验记录与报告留痕）；"
    "功能特色 30%——可解释判定引擎（30+ 原因码、双向检查、最长前缀匹配）、3D 写实机房、诊断统计与解析、实验过程记录与 HTML 实验报告、单文件离线、移动端适配；"
    "文档 20%——教学设计、开发文档、部署说明、AI 声明、分工与作品文档；代码规范 10%——分层模块、58 项单元测试、ESLint 0 问题、纯函数引擎。",
    label="结束语",
)

# ----------------------------------------------------------------------------
# 五、精简版与兜底
# ----------------------------------------------------------------------------

h1("五、10 分钟精简版与演示兜底")
h2("10 分钟精简版")
body("开场定位 30 秒 → 界面与教学设计 1 分钟 → **任务 3 全流程 3 分钟** → 任务 5 或任务 6 二选一 2.5 分钟 → 测验 1 分钟 → 终端 / 实验报告一句带过 + 收尾 1 分钟。")

h2("演示翻车兜底")
add_table(
    ["状况", "处理方式"],
    [
        ["某个任务被点乱 / 参数改坏", "顶栏点“重置本关”→ 确认，场景恢复初始状态重来"],
        ["上次的本地记录干扰", "用无痕窗口；或在控制台执行 `localStorage.removeItem('tracer-vr:v1')` 后刷新"],
        ["断网 / 现场网络不稳", "直接打开离线单文件 `release/虚拟机房网络配置教学系统-3D.html`"],
        ["参数填错、ping 不通", "不用怕：正好让系统展示“原因 + 建议”的诊断能力，再按建议修复"],
        ["手机 / 平板显示旧页面", "强刷 `https://tracer-vr.wwyl-room.cn/?v=4`，或换系统自带浏览器 / Chrome"],
        ["终端输入没反应", "需先在 3D 场景中选中一台设备；终端只对选中设备生效"],
        ["3D 区域提示初始化失败", "确认浏览器支持 WebGL2（Edge / Chrome 90+、Safari 15+），开启硬件加速后重试"],
    ],
    [5.2, 11.5],
    font_size=9.3,
)

# ----------------------------------------------------------------------------
# 六、答辩问答
# ----------------------------------------------------------------------------

h1("六、答辩问答准备")
qa = [
    (
        "为什么不做 VR 头显，做 Web 3D 行吗？",
        "受硬件与时间条件限制，我们按作业“可演示、可交互、体现教学设计”的要求，用 Web 3D 把真实感与判定引擎做扎实；"
        "Web 3D 在机房电脑、平板、手机上都能直接打开，覆盖的演示场景更广。架构上可继续接 WebXR 适配头显（见开发文档扩展方向）。",
    ),
    (
        "“配对了就通、配错了不通且说得出原因”是怎么保证的？",
        "判定引擎是纯函数分层检查：物理链路 → 端口 / VLAN → IP / 掩码 / 网关 → 路由（最长前缀匹配）→ 下一跳可达 → 回程可达；"
        "每一层失败都返回原因码、失效阶段与修改建议；去程与回程分别检查；任务检测还要求历史中有真实成功的 ping 记录。"
        "58 项单元测试（其中引擎 / 任务 30 项、报告 8 项）覆盖正常、VLAN 隔离、网关错误、缺路由、回程不通、静态路由无效、环路等场景，以及实验报告的统计、薄弱点聚合与 HTML 转义。",
    ),
    (
        "这是真实协议栈还是模拟？",
        "是面向教学的规则级模拟：不生成真实以太网帧 / ARP / ICMP 报文，但严格模拟教学需要的关键规则（VLAN、子网、网关、最长前缀、下一跳、回程），"
        "因此结果稳定、可解释、可单元测试、零依赖。若换成真实协议栈，学校机房环境依赖与排错成本会显著增加；这是有意识的取舍。",
    ),
    (
        "为什么只配去程路由不通？",
        "ping 需要请求与响应：请求按 R1 的路由到达目标网段后，目标主机回包必须能沿 R2 → R1 → PC0 返回；只配去程时回程缺路由，引擎会以 RETURN_ 前缀给出“回程不可达”类原因。",
    ),
    (
        "任务完成判定会不会“配一下就自动算过”？",
        "不会。每个任务的步骤由 runCheck 原语驱动（线缆、连接关系、接口 IP、静态路由、同 VLAN、成功 ping 记录等）；"
        "涉及 ping 的步骤必须在历史里存在一次真实成功的 ping 才打勾，而不是只看配置文本。",
    ),
    (
        "如何保证“任务、测验”与教学目标一致？",
        "先做教学设计（目标、重难点、流程、评价），再把目标拆成 6 个递进任务 + 自由实训 + 6 道测验题；"
        "每个任务的步骤就是可观察的行为目标（连线、配 IP、修 VLAN、配接口 / 静态路由、ping 验证），通关弹窗回扣知识点。",
    ),
    (
        "写实感和技术特色体现在哪里？",
        "程序化贴图（木纹、地板、丝印、白板、屏幕内容等）、PMREM 环境反射、PCFSoft 阴影、ACES 色调映射、曲线网线、端口 LED、报文动画、实时屏幕；"
        "零外部素材、单文件约 804 KB；桌面 / 移动端同一份文件；移动端有曝光 / 像素比 / 阴影降级与触屏端口选择器；自动记录每一步并导出可打印的 HTML 实验报告。",
    ),
    (
        "AI 是怎么用的？",
        "如实说明：AI 辅助生成代码、测试、文档初稿与移动端适配、部署脚本；小组完成需求与教学目标确定、教学设计审核、真实浏览器 / 手机验收与反馈、"
        "服务器与域名解析、云控制台操作、答辩准备。完整清单见《AI 使用声明》。",
    ),
    (
        "数据保存在哪里？换电脑会丢吗？",
        "保存在当前浏览器的 localStorage（键 `tracer-vr:v1`），包括拓扑、历史、进度、测验与实验记录（journal）；换设备 / 换浏览器互不影响，实验记录也不会自动上传服务器。换电脑前请在“报告”里导出 HTML / JSON；教师端批量汇总与云同步是后续扩展方向。",
    ),
    (
        "实验报告记录了什么？教师怎么用它了解薄弱环节？",
        "记录每一步操作：连线 / 断线、PC 配置、交换机 VLAN、路由器接口、静态路由增删、终端命令、任务步骤与通关、测验提交；错误与失败也不会丢：非法输入、同设备连线、错误命令、失败 ping 的失效阶段 / 原因码 / 建议、测验错题。"
        "报告会按“ping 失败 / 测验答错 / 操作·输入错误”聚合**薄弱知识点**并统计次数，给出最近一次的表现与建议，同时按（场景、目标 IP）还原“尝试几次、失败几次、最终是否连通”的波折过程；支持导出 HTML（可打印 / 另存 PDF）与 JSON 原始记录。",
    ),
]
for i, (q, a) in enumerate(qa, 1):
    p = doc.add_paragraph()
    para_spacing(p, before=4, after=1, line=1.3)
    set_font(p.add_run(f"Q{i}. "), bold=True, color=BLUE)
    set_font(p.add_run(q), bold=True, color=DARK)
    p = doc.add_paragraph()
    para_spacing(p, after=4, line=1.32, indent=0.55)
    set_font(p.add_run("答："), bold=True, color=NAVY)
    add_md_runs(p, a)

# ----------------------------------------------------------------------------
# 七、关键数字速记
# ----------------------------------------------------------------------------

h1("七、关键数字速记")
add_table(
    ["项目", "数值 / 说明"],
    [
        ["教学场景", "6 个递进任务 + 1 个自由实训；“任务 3 · VLAN 隔离排查”为默认演示场景"],
        ["课后测验", "6 道形成性评价题，自动判分 + 逐题解析"],
        ["教学设计", "2 课时（90 分钟）方案，含学情分析、目标、重难点、流程、评价与反思"],
        ["判定引擎", "30+ 失败原因码；分层诊断 + 去程 / 回程双向检查 + 最长前缀匹配"],
        ["自动化测试", "58 项单元测试（ip 10、engine 30、commands 10、report 8）全部通过；ESLint 0 问题"],
        ["构建产物", "单个 `dist/index.html`，约 804 KB（gzip ≈ 218 KB），离线可用"],
        ["3D 机房", "约 13.2 m × 8.4 m × 3.05 m；程序化建模与贴图，零外部素材"],
        ["实验记录与报告", "自动记录每一步（最多 2000 条，含错误 / 失败 ping / 测验错题）；薄弱知识点聚合 + 波折修复；导出 HTML（可打印 / 存 PDF）与 JSON"],
        ["移动端适配", "≤900px 断点；375–430px 手机与 iPad 竖屏移动布局；iPad 横屏三栏布局"],
        ["文档与截图", "作品文档（综合版）+ 本演示脚本 + 教学 / 开发 / 部署 / AI 声明 / 分工 + 16 张截图（含 4 张移动端、3 张实验报告）"],
        ["线上部署", "https://tracer-vr.wwyl-room.cn/ ；Nginx + Let's Encrypt 证书（有效期至 2027-03-28，自动续期）"],
    ],
    [3.2, 13.5],
    font_size=9.3,
)

# ----------------------------------------------------------------------------
# 附录：关键画面
# ----------------------------------------------------------------------------

h1("附录：关键画面参考")

shots = [
    ("01-main.png", "图 1  主界面与默认演示任务（3D 虚拟网络实训室）", 15.3),
    ("02-ping-fail.png", "图 2  任务 3 失败诊断：VLAN 隔离导致 ping 不通，给出原因、建议与诊断过程", 15.3),
    ("03-ping-success.png", "图 3  修复 SW1 端口 VLAN 后 ping 通：报文沿路径动画、任务步骤全部打勾", 15.3),
    ("12-mobile-picker.png", "图 4  移动端连线：点设备弹出大号端口选择器（可在 3D 中继续旋转 / 缩放）", 8.4),
    ("14-report-modal.png", "图 5  实验报告弹窗：统计卡、薄弱知识点与完整过程记录（错误 / 失败条目红色标出并附建议）", 15.3),
    ("15-report-export.png", "图 6  导出的 HTML 实验报告：基本信息、薄弱知识点、波折与修复、达标与测验错题、按场景的完整时间线", 15.3),
]
for fname, caption, width in shots:
    path = IMAGES / fname
    if not path.exists():
        continue
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    para_spacing(p, before=4, after=2, line=1.0)
    p.add_run().add_picture(str(path), width=Cm(width))
    cp = doc.add_paragraph()
    cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    para_spacing(cp, after=8, line=1.2)
    set_font(cp.add_run(caption), size=8.8, color=GRAY)

doc.save(str(OUT))
print("saved:", OUT)
