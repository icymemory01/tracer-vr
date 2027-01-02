#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 docs/ 下的 Markdown 文档合并生成一份排版良好的 Word 作品文档。
用法（使用 DSH 自带 Python / python-docx）：
    python scripts/build_docx.py
输出：docs/虚拟机房网络配置教学系统-作品文档.docx
"""
import os
import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor, Emu
from docx.enum.text import WD_LINE_SPACING

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
OUT = Path(os.environ.get("DOCX_OUT", str(DOCS / "虚拟机房网络配置教学系统-作品文档.docx")))
# 预览用缩放：整体按比例缩小页面、字体、边距与表格/图片宽度
# （用于规避本机 LibreOffice 预览光栅化时的 4/3 缩放问题；正式文档使用默认 SCALE=1）
SCALE = float(os.environ.get("DOCX_SCALE", "1") or "1")


def _pt(v):
    return Pt(v * SCALE)


def _cm(v):
    return Cm(v * SCALE)


BODY_FONT = "微软雅黑"
MONO_FONT = "Consolas"
HEAD_FONT = "微软雅黑"
NAVY = RGBColor(0x0B, 0x30, 0x5B)
BLUE = RGBColor(0x0E, 0x74, 0x90)
GRAY = RGBColor(0x59, 0x6B, 0x7E)
DARK = RGBColor(0x1F, 0x2A, 0x37)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)

PARTS = [
    ("第一部分", "教学设计", "教学设计.md"),
    ("第二部分", "开发文档", "开发文档.md"),
    ("第三部分", "部署与运行说明", "部署与运行说明.md"),
    ("第四部分", "AI 使用声明", "AI声明.md"),
    ("第五部分", "小组人员、分工与贡献比例", "小组分工与贡献比例.md"),
]

SHOTS = [
    ("01-main.png", "图 1  主界面：3D 虚拟网络实训室（默认演示任务 3）"),
    ("02-ping-fail.png", "图 2  连通性诊断：VLAN 隔离导致 ping 不通，右侧给出原因、建议与逐步诊断过程"),
    ("03-ping-success.png", "图 3  修复 SW1 端口 VLAN 后再次 ping：请求/回复报文沿真实路径动画，任务全部步骤打勾"),
    ("04-completion.png", "图 4  任务通关弹窗：汇总完成步骤、ping 次数、失败类型与核心知识回顾"),
    ("05-task5-router.png", "图 5  任务 5 双路由器场景全景 + R1 接口与静态路由配置面板"),
    ("08-focus-pc.png", "图 6  PC 近距特写：写实模型与实时刷新的显示器画面（地址、掩码、链路状态）"),
    ("06-terminal.png", "图 7  类 Cisco IOS 教学终端：ipconfig / ping / show 命令与失败原因输出"),
    ("07-quiz.png", "图 8  课后形成性测验：自动判分、逐题对错与解析"),
    ("09-free-lab.png", "图 9  自由实训：双区域双路由器场景，学生独立完成地址规划、接口配置与静态路由"),
    ("10-mobile-main.png", "图 10  移动端主界面（390×844 竖屏）：3D 机房占满屏幕，顶栏仅保留 任务 / 终端 / 更多"),
    ("11-mobile-config.png", "图 11  移动端选中 PC 后从底部弹出配置面板：大号输入框、应用配置与 Ping 测试"),
    ("12-mobile-picker.png", "图 12  移动端连线：点设备后在弹出的端口选择器中选择端口（显示连接状态 / VLAN / IP）"),
    ("13-mobile-completion.png", "图 13  移动端完成任务 3 后的通关弹窗（已实现失败诊断 → 修改 VLAN → ping 通全流程）"),
    ("14-report-modal.png", "图 14  实验报告弹窗：学生信息、记录步数 / 错误 / ping 成功失败 / 任务 / 测验统计、薄弱知识点与完整过程记录"),
    ("15-report-export.png", "图 15  导出的 HTML 实验报告（自包含、可打印 / 另存 PDF）：基本信息、薄弱知识点、波折与修复、达标与测验错题、完整时间线"),
    ("16-mobile-report.png", "图 16  移动端实验报告（“更多 → 实验报告”）：统计卡、薄弱知识点与导出按钮"),
]


# ----------------------------------------------------------------------------
# 基础工具
# ----------------------------------------------------------------------------

def set_run_font(run, name=BODY_FONT, size=None, bold=None, color=None, italic=None, mono=False):
    font = run.font
    if mono:
        font.name = MONO_FONT
        rpr = run._element.get_or_add_rPr()
        rfonts = rpr.find(qn("w:rFonts"))
        if rfonts is None:
            rfonts = OxmlElement("w:rFonts")
            rpr.append(rfonts)
        rfonts.set(qn("w:ascii"), MONO_FONT)
        rfonts.set(qn("w:hAnsi"), MONO_FONT)
        rfonts.set(qn("w:eastAsia"), BODY_FONT)
    else:
        font.name = name
        rpr = run._element.get_or_add_rPr()
        rfonts = rpr.find(qn("w:rFonts"))
        if rfonts is None:
            rfonts = OxmlElement("w:rFonts")
            rpr.append(rfonts)
        rfonts.set(qn("w:ascii"), name)
        rfonts.set(qn("w:hAnsi"), name)
        rfonts.set(qn("w:eastAsia"), name)
    if size is not None:
        font.size = _pt(size)
    if bold is not None:
        font.bold = bold
    if italic is not None:
        font.italic = italic
    if color is not None:
        font.color.rgb = color
    return run


def shade(cell_or_par, hex_fill):
    el = cell_or_par._tc if hasattr(cell_or_par, "_tc") else cell_or_par._p
    pr = el.get_or_add_tcPr() if hasattr(el, "get_or_add_tcPr") else el.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    pr.append(shd)


def add_md_runs(par, text, size=10.5, color=DARK, bold=False, mono_all=False):
    """支持 **粗体** 与 `等宽` 行内格式。"""
    if text is None:
        return
    if mono_all:
        r = par.add_run(text)
        set_run_font(r, size=size, bold=bold, color=color, mono=True)
        return
    tokens = re.split(r"(\*\*[^*]+\*\*|`[^`]+`)", text)
    for tk in tokens:
        if not tk:
            continue
        if tk.startswith("**") and tk.endswith("**"):
            r = par.add_run(tk[2:-2])
            set_run_font(r, size=size, bold=True, color=color)
        elif tk.startswith("`") and tk.endswith("`"):
            r = par.add_run(tk[1:-1])
            set_run_font(r, size=size - 0.5, bold=bold, color=color, mono=True)
        else:
            r = par.add_run(tk)
            set_run_font(r, size=size, bold=bold, color=color)


def set_paragraph_spacing(par, before=0, after=4, line=1.35):
    pf = par.paragraph_format
    pf.space_before = _pt(before)
    pf.space_after = _pt(after)
    pf.line_spacing = line


def add_bottom_border(par, color="1F6FB2", size=12):
    ppr = par._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), color)
    pbdr.append(bottom)
    ppr.append(pbdr)


def add_page_number_footer(section, text):
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(text + "　·　第 ")
    set_run_font(r, size=8.5, color=GRAY)
    # PAGE 域
    run = p.add_run()
    set_run_font(run, size=8.5, color=GRAY)
    fld1 = OxmlElement("w:fldChar"); fld1.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText"); instr.set(qn("xml:space"), "preserve"); instr.text = "PAGE"
    fld2 = OxmlElement("w:fldChar"); fld2.set(qn("w:fldCharType"), "end")
    run._r.append(fld1); run._r.append(instr); run._r.append(fld2)
    r2 = p.add_run(" 页")
    set_run_font(r2, size=8.5, color=GRAY)


def page_break(doc):
    p = doc.add_paragraph()
    p.add_run().add_break(WD_BREAK.PAGE)


# ----------------------------------------------------------------------------
# 文档样式
# ----------------------------------------------------------------------------

def setup_styles(doc):
    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = BODY_FONT
    normal.font.size = _pt(10.5)
    normal.font.color.rgb = DARK
    rpr = normal.element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts"); rpr.append(rfonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia"):
        rfonts.set(qn(attr), BODY_FONT)
    normal.paragraph_format.line_spacing = 1.35
    normal.paragraph_format.space_after = _pt(4)

    for name, size, color, before, after in [
        ("Heading 1", 20, NAVY, 4, 10),
        ("Heading 2", 14, NAVY, 12, 6),
        ("Heading 3", 12, BLUE, 9, 4),
    ]:
        st = styles[name]
        st.font.name = HEAD_FONT
        st.font.size = _pt(size)
        st.font.bold = True
        st.font.color.rgb = color
        rpr = st.element.get_or_add_rPr()
        rfonts = rpr.find(qn("w:rFonts"))
        if rfonts is None:
            rfonts = OxmlElement("w:rFonts"); rpr.append(rfonts)
        for attr in ("w:ascii", "w:hAnsi", "w:eastAsia"):
            rfonts.set(qn(attr), HEAD_FONT)
        st.paragraph_format.space_before = _pt(before)
        st.paragraph_format.space_after = _pt(after)
        st.paragraph_format.keep_with_next = True
        st.paragraph_format.line_spacing = 1.2


# ----------------------------------------------------------------------------
# Markdown 解析与渲染
# ----------------------------------------------------------------------------

def is_table_line(line):
    return line.strip().startswith("|") and line.strip().endswith("|") and line.count("|") >= 2


def split_row(line):
    text = line.strip()
    if text.startswith("|"):
        text = text[1:]
    if text.endswith("|"):
        text = text[:-1]
    cells = []
    buf = []
    in_code = False
    for ch in text:
        if ch == "`":
            in_code = not in_code
            buf.append(ch)
        elif ch == "|" and not in_code:
            cells.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
    cells.append("".join(buf).strip())
    return cells


def is_sep_row(cells):
    return all(re.fullmatch(r":?-{2,}:?", c.replace(" ", "")) for c in cells if c)


def add_table(doc, rows):
    header = rows[0]
    body = rows[1:]
    ncol = len(header)
    table = doc.add_table(rows=1 + len(body), cols=ncol)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    usable = 16.2  # cm
    # 列宽按内容长度分配
    weights = []
    for ci in range(ncol):
        mx = len(header[ci]) if ci < len(header) else 4
        for r in body:
            if ci < len(r):
                mx = max(mx, min(len(r[ci]), 60))
        weights.append(max(6, mx))
    total = sum(weights)
    widths = [_cm(usable * w / total) for w in weights]

    def fill_cell(cell, text, bold=False, color=DARK, size=9.5, header_cell=False):
        cell.width = widths[cell_idx[0]]
        cell.text = ""
        p = cell.paragraphs[0]
        set_paragraph_spacing(p, before=1.5, after=1.5, line=1.25)
        add_md_runs(p, text, size=size, color=color, bold=bold)

    for ci, h in enumerate(header):
        cell_idx = [ci]
        cell = table.rows[0].cells[ci]
        fill_cell(cell, h, bold=True, color=WHITE, size=9.5, header_cell=True)
        shade(cell, "1F3B57")
        cell.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER

    for ri, r in enumerate(body):
        for ci in range(ncol):
            cell_idx = [ci]
            cell = table.rows[ri + 1].cells[ci]
            text = r[ci] if ci < len(r) else ""
            fill_cell(cell, text, size=9.2)
            if ri % 2 == 1:
                shade(cell, "F2F6FA")

    # 表头重复
    trpr = table.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader"); th.set(qn("w:val"), "true"); trpr.append(th)
    # 与后文留白
    sp = doc.add_paragraph()
    set_paragraph_spacing(sp, before=0, after=2, line=1.0)
    sp_pr = sp._p.get_or_add_pPr()
    rpr = OxmlElement("w:rPr"); sz = OxmlElement("w:sz"); sz.set(qn("w:val"), "4"); rpr.append(sz); sp_pr.append(rpr)


def add_code_block(doc, lines):
    for ln in lines:
        p = doc.add_paragraph()
        set_paragraph_spacing(p, before=0, after=0, line=1.15)
        p.paragraph_format.left_indent = _cm(0.25)
        shade(p, "F3F5F8")
        r = p.add_run(ln if ln else " ")
        set_run_font(r, size=8.5, color=RGBColor(0x23, 0x32, 0x44), mono=True)


def add_image(doc, path, caption, width_cm=15.2):
    if not path.exists():
        print("WARN missing image:", path)
        return
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(p, before=4, after=2, line=1.0)
    p.paragraph_format.keep_with_next = True
    run = p.add_run()
    run.add_picture(str(path), width=_cm(width_cm))
    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(cap, before=0, after=8, line=1.1)
    r = cap.add_run(caption)
    set_run_font(r, size=8.5, color=GRAY, italic=True)


def render_markdown(doc, md_text, first_h1_skipped=False):
    lines = md_text.splitlines()
    i = 0
    skipped_h1 = False
    while i < len(lines):
        line = lines[i]
        s = line.strip()

        # 代码块
        if s.startswith("```"):
            j = i + 1
            code_lines = []
            while j < len(lines) and not lines[j].strip().startswith("```"):
                code_lines.append(lines[j])
                j += 1
            add_code_block(doc, code_lines)
            i = j + 1
            continue

        # 表格
        if is_table_line(line):
            rows = []
            while i < len(lines) and is_table_line(lines[i]):
                cells = split_row(lines[i])
                if not is_sep_row(cells):
                    rows.append(cells)
                i += 1
            if rows:
                add_table(doc, rows)
            continue

        # 标题
        if s.startswith("### "):
            p = doc.add_paragraph(style="Heading 3")
            add_md_runs(p, s[4:], size=12, color=BLUE, bold=True)
            i += 1
            continue
        if s.startswith("## "):
            p = doc.add_paragraph(style="Heading 2")
            add_md_runs(p, s[3:], size=14, color=NAVY, bold=True)
            add_bottom_border(p, color="C9D9EA", size=6)
            i += 1
            continue
        if s.startswith("# "):
            if not skipped_h1:
                p = doc.add_paragraph(style="Heading 1")
                add_md_runs(p, s[2:], size=20, color=NAVY, bold=True)
                add_bottom_border(p, color="1F6FB2", size=14)
                skipped_h1 = True
            i += 1
            continue

        # 分隔线
        if s == "---":
            i += 1
            continue

        # 图片
        m = re.match(r"!\[([^\]]*)\]\(([^)]+)\)", s)
        if m:
            alt, rel = m.group(1), m.group(2)
            add_image(doc, (ROOT / rel), alt)
            i += 1
            continue

        # 引用
        if s.startswith("> "):
            p = doc.add_paragraph()
            set_paragraph_spacing(p, before=2, after=4, line=1.35)
            p.paragraph_format.left_indent = _cm(0.4)
            shade(p, "F4F7FB")
            add_md_runs(p, s[2:], size=9.5, color=GRAY)
            i += 1
            continue

        # 无序列表
        if re.match(r"^[-*]\s+", s):
            p = doc.add_paragraph()
            set_paragraph_spacing(p, before=0.5, after=1.5, line=1.32)
            p.paragraph_format.left_indent = _cm(0.55)
            p.paragraph_format.first_line_indent = _cm(-0.32)
            r = p.add_run("• ")
            set_run_font(r, size=10.5, color=BLUE, bold=True)
            add_md_runs(p, re.sub(r"^[-*]\s+", "", s), size=10.5)
            i += 1
            continue

        # 有序列表
        m = re.match(r"^(\d+)\.\s+(.*)$", s)
        if m:
            p = doc.add_paragraph()
            set_paragraph_spacing(p, before=0.5, after=1.5, line=1.32)
            p.paragraph_format.left_indent = _cm(0.6)
            p.paragraph_format.first_line_indent = _cm(-0.35)
            r = p.add_run(f"{m.group(1)}. ")
            set_run_font(r, size=10.5, color=BLUE, bold=True)
            add_md_runs(p, m.group(2), size=10.5)
            i += 1
            continue

        # 空行
        if not s:
            i += 1
            continue

        # 普通段落
        p = doc.add_paragraph()
        set_paragraph_spacing(p, before=0, after=4, line=1.35)
        add_md_runs(p, s, size=10.5)
        i += 1
    return skipped_h1


# ----------------------------------------------------------------------------
# 封面与目录页
# ----------------------------------------------------------------------------

def build_cover(doc):
    # 顶部留白
    for _ in range(3):
        p = doc.add_paragraph()
        set_paragraph_spacing(p, before=0, after=0, line=1.0)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("虚拟机房网络配置教学系统（3D）")
    set_run_font(r, size=26, bold=True, color=NAVY)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(p, before=6, after=2)
    r = p.add_run("—— 虚拟网络实训室 · 可解释 Ping 判定引擎 ——")
    set_run_font(r, size=12, color=BLUE)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(p, before=10, after=12)
    add_bottom_border(p, color="1F6FB2", size=16)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(p, before=2, after=2)
    r = p.add_run("作品文档")
    set_run_font(r, size=16, bold=True, color=DARK)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(p, before=0, after=18)
    r = p.add_run("教学设计 · 开发文档 · 部署运行 · AI 声明 · 小组分工")
    set_run_font(r, size=10.5, color=GRAY)

    rows = [
        ("作品名称", "虚拟机房网络配置教学系统（3D）"),
        ("作品类别", "VR 教育小应用（Web 3D 可演示版本，单文件离线运行）"),
        ("适用课程", "计算机网络基础 / 网络组建与维护 / 网络设备配置实训"),
        ("技术栈", "Three.js r180 · Vite 6（单文件）· 原生 JavaScript / CSS"),
        ("设计依据", "《网络连通性判定逻辑设计文档》V1.0"),
        ("提交日期", "2026 年 12 月"),
        ("小组信息", "组长：____________　组员：____________（详见第五部分）"),
    ]
    table = doc.add_table(rows=len(rows), cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    for ri, (k, v) in enumerate(rows):
        c0, c1 = table.rows[ri].cells
        c0.width = _cm(3.4); c1.width = _cm(12.2)
        c0.text = ""; c1.text = ""
        p0 = c0.paragraphs[0]; p0.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        set_paragraph_spacing(p0, before=3, after=3, line=1.2)
        r0 = p0.add_run(k)
        set_run_font(r0, size=9.5, bold=True, color=NAVY)
        p1 = c1.paragraphs[0]
        set_paragraph_spacing(p1, before=3, after=3, line=1.2)
        add_md_runs(p1, v, size=9.5)
        shade(c0, "EEF3F9")
    page_break(doc)


def build_overview(doc):
    p = doc.add_paragraph(style="Heading 1")
    add_md_runs(p, "文档总览与交付清单", size=20, color=NAVY, bold=True)
    add_bottom_border(p, color="1F6FB2", size=14)

    intro = (
        "本作品以《网络连通性判定逻辑设计文档》V1.0 为依据，围绕“配对了就通、配错了不通且能说出原因”的教学目标，"
        "在浏览器中搭建了一个写实的 3D 虚拟网络实训室：学生可以动手拉网线、配置 PC 地址、划分交换机端口 VLAN、"
        "配置路由器接口与静态路由，并通过可解释的 Ping 引擎得到连通结果、失败原因与排错建议。"
    )
    p = doc.add_paragraph()
    set_paragraph_spacing(p, before=4, after=6, line=1.4)
    add_md_runs(p, intro, size=10.5)

    p = doc.add_paragraph(style="Heading 2")
    add_md_runs(p, "文档结构", size=14, color=NAVY, bold=True)
    rows = [
        ["部分", "内容", "要点"],
        ["第一部分", "教学设计", "课程信息、学情分析、三维教学目标、重难点、教学策略、90 分钟教学过程、6 个任务与自由实训、评价设计、课程思政、与作业评价标准的对应"],
        ["第二部分", "开发文档", "目标提炼、技术选型、模块与数据模型、可解释 Ping 引擎（L2/L3/回程/原因码）、任务与检测原语、3D 场景与交互、UI、持久化、测试与质量保障、已知简化与扩展方向"],
        ["第三部分", "部署与运行说明", "交付物清单、双击离线运行、本地开发/服务命令、操作指南与终端命令、课堂部署建议、FAQ"],
        ["第四部分", "AI 使用声明", "AI 工具、AI 完成的工作、人工完成的工作、参与程度与诚信承诺"],
        ["第五部分", "小组分工与贡献比例", "小组信息、分工与贡献比例表（提交前按实际填写）、答辩分工建议"],
        ["附录", "作品运行截图", "16 张运行截图：主界面、失败诊断、连通验证、通关弹窗、静态路由场景、PC 特写、终端、测验、自由实训，4 张移动端截图（主界面 / 底部配置面板 / 端口选择器 / 通关弹窗），以及 3 张实验报告截图（报告弹窗 / 导出的 HTML 报告 / 移动端报告）"],
    ]
    add_table(doc, rows)

    p = doc.add_paragraph(style="Heading 2")
    add_md_runs(p, "交付物与运行方式", size=14, color=NAVY, bold=True)
    for item in [
        "**在线地址**：`https://tracer-vr.wwyl-room.cn/`（已部署 HTTPS，HTTP 自动跳转；电脑、平板、手机浏览器均可访问，移动端已做触屏适配）。",
        "**单文件运行产物**：`dist/index.html`（及 `release/虚拟机房网络配置教学系统-3D.html`），约 804 KB，内联全部 JS/CSS，双击即可离线演示（Edge / Chrome 90+）。",
        "**源码**：`src/`（core 纯逻辑层 / scene 3D 层 / ui 界面层）与 `index.html`、`vite.config.js`、`eslint.config.js`；`README.md` 说明结构。",
        "**测试**：`tests/` 下 58 项 `node:test` 单元测试（ip 10 / engine 30 / commands 10 / report 8）；`npm test` 全部通过，`npm run lint` 0 问题。",
        "**文档**：`docs/` 下的 Markdown 文档、本综合版 Word 文档与 `docs/images/` 运行截图。",
        "**快速演示路径**：打开后默认进入任务 3（VLAN 隔离排查）→ 选中 PC0 点击 Ping 读失败原因 → 选中 SW1 把 Fa0/2 的 VLAN 改为 10 → 再次 Ping，看到报文动画与通关弹窗。",
        "**实验过程记录与实验报告**：每一步操作（含错误、失败 ping、测验错题）自动记录在本地；顶栏“报告”可查看薄弱知识点与“失败 → 修复 → 连通”的完整过程，导出可打印的 HTML 实验报告（另存 PDF）与 JSON 原始记录，便于教师了解哪些知识点仍然薄弱。",
    ]:
        p = doc.add_paragraph()
        set_paragraph_spacing(p, before=0, after=2.5, line=1.32)
        p.paragraph_format.left_indent = _cm(0.55)
        p.paragraph_format.first_line_indent = _cm(-0.32)
        r = p.add_run("• ")
        set_run_font(r, size=10.5, color=BLUE, bold=True)
        add_md_runs(p, item, size=10.5)

    p = doc.add_paragraph(style="Heading 2")
    add_md_runs(p, "一句话特色", size=14, color=NAVY, bold=True)
    features = [
        "**写实 3D 机房**：程序化生成的架空地板、木纹工作台、机柜（LED 呼吸闪烁）、门窗、白板、墙贴海报、挂钟、绿植与办公椅；PC / 交换机 / 路由器带丝印面板、端口 LED 与实时变化的 PC 桌面屏幕。",
        "**真实交互**：选择设备、聚焦特写、全景/俯视、点击两个端口连线、点击线缆断开；报文沿真实路径与网线曲线飞行，失败位置显示红色 ✕。",
        "**可解释判定**：源/目标地址 → 物理链路与 VLAN → 网关 → 路由（最长前缀匹配、静态 + 直连）→ 回程，30+ 原因码，每次判定给出原因、建议与诊断过程。",
        "**教学闭环**：6 个递进任务 + 自由实训，步骤自动打勾、诊断统计分类计数、通关弹窗知识点回顾、6 题测验与解析。",
        "**移动端可用**：同一份单文件在 ≤900px 宽度下切换为移动布局——任务左侧抽屉、底部配置面板、“更多”菜单、触屏端口选择器（解决手指点不中小端口）、单指旋转/双指缩放、移动端渲染降级与旧 Safari 兼容补丁；已用 390×844 触屏模拟通关任务 3，并在线上 HTTPS 环境复测。",
        "**可留痕的过程性评价**：自动生成实验过程记录与实验报告，错误与失败（非法输入、错误命令、失败 ping 的阶段 / 原因码 / 建议、测验错题）全部保留并汇总为“薄弱知识点”，既展示成功背后的曲折，也方便教师课后据此辅导。",
    ]
    for item in features:
        p = doc.add_paragraph()
        set_paragraph_spacing(p, before=0, after=2.5, line=1.32)
        p.paragraph_format.left_indent = _cm(0.55)
        p.paragraph_format.first_line_indent = _cm(-0.32)
        r = p.add_run("• ")
        set_run_font(r, size=10.5, color=BLUE, bold=True)
        add_md_runs(p, item, size=10.5)

    page_break(doc)


# ----------------------------------------------------------------------------
# 正文组装
# ----------------------------------------------------------------------------

def build():
    doc = Document()
    setup_styles(doc)

    section = doc.sections[0]
    page_scale = float(os.environ.get("DOCX_PAGE_SCALE", str(SCALE)) or SCALE)
    section.page_width = Cm(21.0 * page_scale)
    section.page_height = Cm(29.7 * page_scale)
    section.top_margin = _cm(2.2)
    section.bottom_margin = _cm(2.0)
    section.left_margin = _cm(2.2)
    section.right_margin = _cm(2.2)
    add_page_number_footer(section, "虚拟机房网络配置教学系统（3D） · 作品文档")

    build_cover(doc)
    build_overview(doc)

    for idx, (part, subtitle, filename) in enumerate(PARTS):
        md_path = DOCS / filename
        if not md_path.exists():
            print("WARN missing markdown:", md_path)
            continue
        p = doc.add_paragraph()
        set_paragraph_spacing(p, before=0, after=0, line=1.0)
        r = p.add_run(part)
        set_run_font(r, size=10.5, bold=True, color=BLUE)
        md_text = md_path.read_text(encoding="utf-8")
        render_markdown(doc, md_text)
        if idx < len(PARTS) - 1:
            page_break(doc)

    # 附录：截图
    page_break(doc)
    p = doc.add_paragraph(style="Heading 1")
    add_md_runs(p, "附录　作品运行截图", size=20, color=NAVY, bold=True)
    add_bottom_border(p, color="1F6FB2", size=14)
    p = doc.add_paragraph()
    set_paragraph_spacing(p, before=0, after=6, line=1.35)
    add_md_runs(
        p,
        "以下截图均来自构建产物 `dist/index.html` 在无头 Edge（Chromium）中的实际运行结果（桌面 1600×900 视口；移动端 390×844 @2x 触屏模拟），未做界面拼贴；"
        "展示默认演示任务、失败诊断、VLAN 修复后的连通验证、通关弹窗、双路由器静态路由场景、PC 写实特写、终端、课后测验、自由实训，以及移动端的主界面、底部配置面板、端口选择器与通关流程；最后 3 张为实验报告相关截图（报告弹窗、导出的 HTML 报告、移动端报告弹窗）。",
        size=10,
        color=DARK,
    )
    for name, caption in SHOTS:
        add_image(doc, DOCS / "images" / name, caption, width_cm=15.0)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(OUT))
    print("saved:", OUT)


if __name__ == "__main__":
    build()

