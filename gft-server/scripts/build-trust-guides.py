from pathlib import Path
from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,PageBreak,KeepTogether
from reportlab.lib.styles import getSampleStyleSheet,ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.pagesizes import A4
from xml.sax.saxutils import escape
import json
root=Path(__file__).resolve().parents[2]
pdfmetrics.registerFont(TTFont('Montserrat',str(root/'assets/fonts/Montserrat.ttf')))
pdfmetrics.registerFont(TTFont('MontserratBold',str(root/'assets/fonts/Montserrat-Bold.ttf')))
styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name='BodyG',fontName='Montserrat',fontSize=9.5,leading=15,spaceAfter=12,textColor=colors.HexColor('#26343b')))
styles.add(ParagraphStyle(name='HeadG',fontName='MontserratBold',fontSize=12,leading=17,spaceBefore=12,spaceAfter=7,textColor=colors.HexColor('#7d1d3c'),keepWithNext=True))
styles.add(ParagraphStyle(name='TitleG',fontName='MontserratBold',fontSize=25,leading=32,spaceAfter=18,textColor=colors.HexColor('#7d1d3c')))
styles.add(ParagraphStyle(name='SmallG',fontName='Montserrat',fontSize=8,leading=12,spaceAfter=9,textColor=colors.HexColor('#5d656b')))
out=root/'gft-server/private/trust-guides';out.mkdir(parents=True,exist_ok=True)
data=json.loads((root/'gft-server/src/data/trust-guides.json').read_text(encoding='utf8'))
for guide in data['guides']:
 target=out/(guide['id']+'.pdf')
 def page(c,d):
  c.saveState();w,h=A4;logo=out/'logo.png';c.drawImage(str(logo),(w-(70 if d.page==1 else 30))/2,h-117 if d.page==1 else h-69,width=70 if d.page==1 else 30,height=70 if d.page==1 else 30,preserveAspectRatio=True,anchor='c',mask='auto');c.setFillColor(colors.HexColor('#7d1d3c'));c.rect(0,h-27,w,27,fill=1,stroke=0);c.setFont('MontserratBold',8);c.setFillColor(colors.white);c.drawString(42,h-18,'GUVAZA FAMILY TRUST | TRUST GUIDES');c.setStrokeColor(colors.HexColor('#d8b66c'));c.line(42,43,w-42,43);c.setFillColor(colors.HexColor('#5d656b'));c.setFont('Montserrat',7);c.drawString(42,31,'Foundational draft | v1.0 | 1 December 2026');c.drawRightString(w-42,31,'Page '+str(d.page));c.restoreState()
 story=[Spacer(1,76),Paragraph(escape(guide['status']),styles['SmallG']),Paragraph(escape(guide['title']),styles['TitleG']),Paragraph(escape(guide['summary']),styles['BodyG']),Paragraph('Prepared from: '+escape(guide['source']),styles['SmallG'])]
 for section in guide['sections']:
  story.extend([Paragraph(escape(section['title']),styles['HeadG']),Paragraph(escape(section['text']),styles['BodyG'])])
 story.extend([Paragraph('Sources checked and legal review references',styles['HeadG']),Paragraph('These references support the jurisdiction correction and review issues; they do not establish legal approval of this draft.',styles['SmallG'])])
 for ref in guide['references']:story.append(Paragraph(escape(ref['title'])+'<br/><link href="'+escape(ref['url'])+'" color="#7d1d3c">'+escape(ref['url'])+'</link>',styles['SmallG']))
 SimpleDocTemplate(str(target),pagesize=A4,rightMargin=44,leftMargin=44,topMargin=79,bottomMargin=60,title=guide['title'],author='Guvaza Family Trust').build(story,onFirstPage=page,onLaterPages=page)
 print(target.name)
