import json
import os
import fitz  # PyMuPDF

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORTFOLIO_JSON = os.path.join(ROOT_DIR, 'data', 'portfolio.json')
OUTPUT_PDF = os.path.join(ROOT_DIR, 'CV.pdf')


def build_cv_pdf():
    with open(PORTFOLIO_JSON, 'r', encoding='utf-8') as f:
        data = json.load(f)

    p = data.get('profile', {})
    projects = data.get('projects', [])
    journey = data.get('journey', [])
    achievements = data.get('achievements', [])

    doc = fitz.open()
    page_w, page_h = 595, 842  # A4
    margin_x = 42
    margin_top = 42
    margin_bottom = 42
    content_w = page_w - 2 * margin_x

    RED = (0.902, 0.224, 0.161)     # #e63929
    BLACK = (0.067, 0.067, 0.067)   # #111111
    GRAY = (0.35, 0.35, 0.37)
    LIGHT_GRAY = (0.88, 0.88, 0.90)

    page = doc.new_page(width=page_w, height=page_h)
    y = margin_top

    def ensure_space(needed_h):
        nonlocal page, y
        if y + needed_h > page_h - margin_bottom:
            page = doc.new_page(width=page_w, height=page_h)
            y = margin_top

    def draw_section_title(title):
        nonlocal y
        ensure_space(28)
        y += 6
        page.insert_text((margin_x, y), title.upper(), fontsize=11, fontname="hebo", color=RED)
        y += 5
        page.draw_line((margin_x, y), (page_w - margin_x, y), color=BLACK, width=1.0)
        y += 12

    def draw_wrapped(text, x, width, fontsize=9.5, fontname="helv", color=BLACK, line_h=13):
        nonlocal y
        words = str(text or '').split()
        if not words:
            return
        lines = []
        cur = words[0]
        for w in words[1:]:
            test = cur + ' ' + w
            if fitz.get_text_length(test, fontname=fontname, fontsize=fontsize) <= width:
                cur = test
            else:
                lines.append(cur)
                cur = w
        lines.append(cur)
        for line in lines:
            ensure_space(line_h + 2)
            page.insert_text((x, y), line, fontsize=fontsize, fontname=fontname, color=color)
            y += line_h

    # Header Banner
    page.insert_text((margin_x, y + 18), "ANUNAY BRINI", fontsize=22, fontname="hebo", color=BLACK)
    y += 26
    role_line = f"{p.get('roleLine1', 'FULL STACK')} {p.get('roleLine2', 'DEVELOPER')}  |  UI/UX & GRAPHIC DESIGNER  |  ML PRACTITIONER"
    page.insert_text((margin_x, y + 8), role_line, fontsize=9.5, fontname="hebo", color=RED)
    y += 20
    contact_line = f"{p.get('email', 'anunaybrini@gmail.com')}   |   {p.get('phone', '+91 8714422410')}   |   {p.get('locationFull', 'Kochi, Kerala, India')}   |   github.com/anunayera-developer"
    page.insert_text((margin_x, y + 4), contact_line, fontsize=8.5, fontname="helv", color=GRAY)
    y += 14
    page.draw_line((margin_x, y), (page_w - margin_x, y), color=RED, width=1.8)
    y += 12

    # About Me
    draw_section_title("About Me")
    draw_wrapped(p.get('aboutSubheadline', ''), margin_x, content_w, fontsize=9.5, color=BLACK, line_h=13.5)
    if p.get('aboutBio'):
        y += 2
        draw_wrapped(p.get('aboutBio', ''), margin_x, content_w, fontsize=9, color=GRAY, line_h=13)

    # Education
    draw_section_title("Education")
    ensure_space(34)
    page.insert_text((margin_x, y), p.get('college', 'Rajagiri College of Social Sciences'), fontsize=10, fontname="hebo", color=BLACK)
    page.insert_text((page_w - margin_x - 65, y), p.get('degreePeriod', '2024 - 2028'), fontsize=9, fontname="hebo", color=RED)
    y += 13
    page.insert_text((margin_x, y), p.get('education', 'B.Sc. (Hons.) Computer Science with Data Analytics'), fontsize=9, fontname="helv", color=GRAY)
    y += 14
    if p.get('school'):
        ensure_space(24)
        page.insert_text((margin_x, y), p.get('school', ''), fontsize=9.5, fontname="hebo", color=BLACK)
        y += 13

    # Experience
    draw_section_title("Experience & Journey")
    for item in journey:
        ensure_space(42)
        title = item.get('title', '')
        period = item.get('period', '')
        page.insert_text((margin_x, y), title, fontsize=10, fontname="hebo", color=BLACK)
        pw = fitz.get_text_length(period, fontname="hebo", fontsize=8.5)
        page.insert_text((page_w - margin_x - pw, y), period, fontsize=8.5, fontname="hebo", color=RED)
        y += 13
        draw_wrapped(item.get('description', ''), margin_x, content_w, fontsize=8.8, color=GRAY, line_h=12.5)
        y += 4

    # Projects (Auto-updated whenever projects change)
    draw_section_title(f"Projects ({len(projects)})")
    for proj in projects:
        ensure_space(46)
        title = proj.get('title', '')
        cat = proj.get('category', '')
        page.insert_text((margin_x, y), title, fontsize=10, fontname="hebo", color=BLACK)
        cw = fitz.get_text_length(cat, fontname="hebo", fontsize=8)
        page.insert_text((page_w - margin_x - cw, y), cat, fontsize=8, fontname="hebo", color=RED)
        y += 12.5
        draw_wrapped(proj.get('description', ''), margin_x, content_w, fontsize=8.8, color=GRAY, line_h=12)
        stack_parts = []
        if proj.get('techStack'):
            stack_parts.append(f"Stack: {proj['techStack']}")
        elif proj.get('languages'):
            stack_parts.append(f"Languages: {', '.join(proj['languages'])}")
        if proj.get('liveUrl'):
            stack_parts.append(f"Live: {proj['liveUrl']}")
        if proj.get('repoUrl'):
            stack_parts.append(f"GitHub: {proj['repoUrl']}")
        if stack_parts:
            draw_wrapped("  |  ".join(stack_parts), margin_x, content_w, fontsize=8, color=BLACK, line_h=11.5)
        y += 4

    # Achievements
    if achievements:
        draw_section_title("Achievements")
        for ach in achievements:
            ensure_space(32)
            page.insert_text((margin_x, y), f"{ach.get('title', '')} ({ach.get('issuer', '')})", fontsize=9.5, fontname="hebo", color=BLACK)
            yr = ach.get('year', '')
            yw = fitz.get_text_length(yr, fontname="hebo", fontsize=8.5)
            page.insert_text((page_w - margin_x - yw, y), yr, fontsize=8.5, fontname="hebo", color=RED)
            y += 12
            draw_wrapped(ach.get('description', ''), margin_x, content_w, fontsize=8.6, color=GRAY, line_h=12)
            y += 3

    # Skills & Languages
    draw_section_title("Skills & Languages")
    skills_text = ", ".join(p.get('skills', []))
    if skills_text:
        draw_wrapped(f"Technical Skills: {skills_text}", margin_x, content_w, fontsize=9, color=BLACK, line_h=13)
    spoken = ", ".join(p.get('spokenLanguages', ['English', 'Malayalam', 'French']))
    y += 2
    draw_wrapped(f"Languages: {spoken}", margin_x, content_w, fontsize=9, color=GRAY, line_h=13)

    doc.save(OUTPUT_PDF)
    doc.close()
    print(f"Generated updated CV.pdf with {len(projects)} projects!")


if __name__ == '__main__':
    build_cv_pdf()
