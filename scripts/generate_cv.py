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

    # Only keep work/role entries (exclude education items duplicated in journey)
    experience = [
        j for j in journey
        if 'degree' not in j.get('company', '').lower()
        and 'school' not in j.get('company', '').lower()
        and 'rajagiri' not in j.get('company', '').lower()
    ]

    doc = fitz.open()
    page_w, page_h = 595, 842  # A4
    margin_x = 50
    margin_top = 48
    margin_bottom = 48
    content_w = page_w - 2 * margin_x

    # Executive Monochrome & Deep Slate Palette (No orange)
    NAVY = (0.094, 0.145, 0.220)    # #182538
    BLACK = (0.08, 0.09, 0.11)      # #14171c
    BODY = (0.24, 0.26, 0.30)       # #3d424d
    MUTED = (0.45, 0.48, 0.53)      # #737a87
    RULE = (0.82, 0.84, 0.87)       # #d1d6de

    page = doc.new_page(width=page_w, height=page_h)
    y = margin_top

    def ensure_space(needed_h):
        nonlocal page, y
        if y + needed_h > page_h - margin_bottom:
            page = doc.new_page(width=page_w, height=page_h)
            y = margin_top

    def draw_section_title(title):
        nonlocal y
        ensure_space(36)
        y += 10
        page.insert_text((margin_x, y), title.upper(), fontsize=10, fontname="hebo", color=NAVY)
        y += 6
        page.draw_line((margin_x, y), (page_w - margin_x, y), color=RULE, width=0.8)
        y += 14

    def draw_wrapped(text, x, width, fontsize=9.3, fontname="helv", color=BODY, line_h=14):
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

    # ---- Executive Header (No Phone Number) ----
    page.insert_text((margin_x, y + 18), "ANUNAY BRINI", fontsize=21, fontname="hebo", color=NAVY)
    y += 28
    page.insert_text(
        (margin_x, y + 4),
        "Full Stack Developer  |  UI/UX Designer  |  Machine Learning Practitioner",
        fontsize=10, fontname="helv", color=BODY
    )
    y += 18
    contact_line = f"{p.get('email', 'anunaybrini@gmail.com')}   |   {p.get('locationFull', 'Kochi, Kerala, India')}   |   github.com/anunayera-developer"
    page.insert_text((margin_x, y + 4), contact_line, fontsize=8.8, fontname="helv", color=MUTED)
    y += 14
    page.draw_line((margin_x, y), (page_w - margin_x, y), color=NAVY, width=1.4)
    y += 12

    # ---- Profile Summary ----
    draw_section_title("Summary")
    draw_wrapped(p.get('aboutSubheadline', ''), margin_x, content_w, fontsize=9.3, color=BODY, line_h=14.5)
    y += 4

    # ---- Education ----
    draw_section_title("Education")
    ensure_space(38)
    page.insert_text((margin_x, y), p.get('college', 'Rajagiri College of Social Sciences'), fontsize=10, fontname="hebo", color=BLACK)
    period = p.get('degreePeriod', '2024 - 2028')
    pw = fitz.get_text_length(period, fontname="helv", fontsize=8.8)
    page.insert_text((page_w - margin_x - pw, y), period, fontsize=8.8, fontname="helv", color=MUTED)
    y += 14
    page.insert_text((margin_x, y), p.get('education', 'B.Sc. (Hons.) Computer Science with Data Analytics'), fontsize=9.2, fontname="helv", color=BODY)
    y += 18
    if p.get('school'):
        ensure_space(24)
        page.insert_text((margin_x, y), p.get('school', ''), fontsize=9.5, fontname="hebo", color=BLACK)
        y += 14

    # ---- Experience ----
    if experience:
        draw_section_title("Experience")
        for item in experience:
            ensure_space(48)
            title = item.get('title', '')
            per = item.get('period', '')
            page.insert_text((margin_x, y), title, fontsize=10, fontname="hebo", color=BLACK)
            pw = fitz.get_text_length(per, fontname="helv", fontsize=8.8)
            page.insert_text((page_w - margin_x - pw, y), per, fontsize=8.8, fontname="helv", color=MUTED)
            y += 14
            draw_wrapped(item.get('description', ''), margin_x, content_w, fontsize=9.0, color=BODY, line_h=13.5)
            y += 8

    # ---- Projects (Auto-updated whenever projects change) ----
    draw_section_title("Selected Projects")
    for proj in projects:
        ensure_space(48)
        title = proj.get('title', '')
        stack = proj.get('techStack') or (", ".join(proj.get('languages', [])))
        page.insert_text((margin_x, y), title, fontsize=10, fontname="hebo", color=BLACK)
        if stack:
            sw = fitz.get_text_length(stack, fontname="helv", fontsize=8.2)
            if sw < content_w * 0.58:
                page.insert_text((page_w - margin_x - sw, y), stack, fontsize=8.2, fontname="helv", color=MUTED)
        y += 14
        draw_wrapped(proj.get('description', ''), margin_x, content_w, fontsize=9.0, color=BODY, line_h=13.5)
        links = []
        if proj.get('liveUrl'):
            links.append(f"Live: {proj['liveUrl']}")
        if proj.get('repoUrl'):
            links.append(f"GitHub: {proj['repoUrl']}")
        if links:
            draw_wrapped("   |   ".join(links), margin_x, content_w, fontsize=8.2, color=NAVY, line_h=12)
        y += 7

    # ---- Skills & Languages ----
    draw_section_title("Technical Skills & Languages")
    skills_text = ", ".join(p.get('skills', []))
    if skills_text:
        draw_wrapped(f"Skills: {skills_text}", margin_x, content_w, fontsize=9.1, color=BODY, line_h=14)
        y += 4
    spoken = ", ".join(p.get('spokenLanguages', ['English', 'Malayalam', 'French']))
    draw_wrapped(f"Languages: {spoken}", margin_x, content_w, fontsize=9.1, color=MUTED, line_h=14)

    doc.save(OUTPUT_PDF)
    doc.close()
    print(f"Generated executive CV.pdf with {len(projects)} projects (no phone number, no orange)!")


if __name__ == '__main__':
    build_cv_pdf()
