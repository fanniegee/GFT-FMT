import PDFDocument from 'pdfkit';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
const font=fileURLToPath(new URL('../../assets/fonts/Montserrat.ttf',import.meta.url));
export async function renderGftPayslip(row,{name='Guvaza Family Trust',logo}={}){
 const doc=new PDFDocument({size:'A4',margin:42,font,info:{Title:'GFT Payslip '+row.period,Author:name,Subject:'Private employee payroll statement'}}),chunks=[];
 const result=new Promise((resolve,reject)=>{doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
 doc.registerFont('MontserratBold',fileURLToPath(new URL('../../assets/fonts/Montserrat-Bold.ttf',import.meta.url)));
 const regular=()=>doc.font(font),bold=()=>doc.font('MontserratBold');
 const s=row.snapshot,w=doc.page.width,maroon='#86183d',ink='#17232d',gray='#60717e';
 doc.rect(0,0,w,126).fill(maroon);
 if(logo){try{const jpeg=await sharp(logo,{limitInputPixels:20000000}).resize(180,180,{fit:'contain',background:'#ffffff'}).flatten({background:'#ffffff'}).jpeg().toBuffer();doc.roundedRect(42,30,64,64,10).fill('#ffffff');doc.image(jpeg,46,34,{width:56,height:56});}catch{}}
 bold();doc.fillColor('#ffffff').fontSize(18).text(name,120,31,{width:w-165,height:45});regular();doc.fontSize(11).text('PRIVATE EMPLOYEE PAYSLIP',120,82,{width:400});
 bold();doc.fillColor(ink).fontSize(24).text(row.status==='VOID'?'VOID salary statement':'Salary statement',42,155);regular();doc.fontSize(12).fillColor(gray).text('Reporting period: '+row.period,42,192);
 if(s.payPeriodStart)doc.fontSize(10).fillColor(gray).text('Pay dates: '+s.payPeriodStart+' to '+s.payPeriodEnd+' · '+(s.payFrequency||''),42,211,{width:w-84});
 let y=233;
 function field(label,value){doc.fillColor(gray).fontSize(9).text(label.toUpperCase(),42,y,{width:150});doc.fillColor(ink).fontSize(11).text(String(value||'Not recorded'),205,y-2,{width:w-247});y+=Math.max(29,doc.heightOfString(String(value||'Not recorded'),{width:w-247})+12);}
 field('Employer',s.companyName);field('Employee',s.employeeName);field('Employee number',s.employeeNumber);field('Position',s.jobTitle);
 y+=8;doc.roundedRect(42,y,w-84,32,5).fill('#edf1f3');doc.fontSize(10).fillColor(ink).text('EARNINGS & DEDUCTIONS',56,y+9);y+=50;
 function amount(label,value){doc.fillColor(ink).fontSize(11).text(label,56,y,{width:340});doc.text(s.currency+' '+value,390,y,{width:w-445,align:'right'});y+=27;}
 amount('Gross earnings',s.gross);
 if(s.deductionItems?.length)for(const item of s.deductionItems)amount(item.name,item.amount);
 amount('Total deductions',s.deductions);
 doc.roundedRect(42,y+4,w-84,53,6).fill(maroon);bold();doc.fillColor('#ffffff').fontSize(13).text('NET SALARY',56,y+22);doc.fontSize(18).text(s.currency+' '+s.net,300,y+18,{width:w-356,align:'right'});y+=80;
 regular();doc.fillColor(ink).fontSize(10).text('Payroll status: '+row.status,42,y);y+=20;
 doc.fillColor(gray).fontSize(9).text(row.settled_at?'Confirmed settlement reference: '+row.settlement_reference:'Payment settlement is not confirmed by this payslip. Authorisation alone does not prove that salary was paid.',42,y,{width:w-84});y=doc.y+18;
 if(s.paymentMethod)doc.text('Receiving method: '+s.paymentMethod+' · '+(s.maskedDestination||''),42,y,{width:w-84});
 doc.moveTo(42,765).lineTo(w-42,765).strokeColor('#d0d8dd').stroke();doc.fillColor(gray).fontSize(8).text('Statement reference: '+row.id,42,774,{width:w-84,lineBreak:false});doc.text('Generated from recorded, authorised payroll. Keep this document private.',42,787,{width:w-84,lineBreak:false});doc.end();return result;
}
export async function loadPayslipBranding(query){
 const {rows:[r]}=await query("SELECT config_value FROM configuration WHERE config_key='public_site'");const config=r?.config_value||{};
 let logo;
 try{if(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(config.logo||''))logo=Buffer.from(config.logo.split(',')[1],'base64');
 else if(/^(?:\/?|\.\/)?assets\/[A-Za-z0-9_ .%()-]+\.(?:png|jpe?g|webp)$/i.test(config.logo||'')){const filename=decodeURIComponent(config.logo.replace(/^(?:\.\/|\/)/,''));if(!filename.includes('..'))logo=await readFile(fileURLToPath(new URL('../../'+filename,import.meta.url)));}
 }catch{}
 return {name:config.name||'Guvaza Family Trust',logo};
}
