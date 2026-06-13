import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import { writeFileSync } from 'fs'

const doc = await PDFDocument.create()
const page = doc.addPage([842, 595]) // A4 landscape pt
const font = await doc.embedFont(StandardFonts.Helvetica)
const draw = (x,y,w,h)=>page.drawRectangle({x,y,width:w,height:h,borderColor:rgb(0,0,0),borderWidth:1})
// building facade outline
draw(200,150,400,250)
// roof triangle-ish (two lines)
page.drawLine({start:{x:200,y:400},end:{x:400,y:470},thickness:1,color:rgb(0,0,0)})
page.drawLine({start:{x:400,y:470},end:{x:600,y:400},thickness:1,color:rgb(0,0,0)})
// windows
draw(250,200,80,100); draw(470,200,80,100)
// dimension texts (mm)
const t=(s,x,y,sz=14)=>page.drawText(s,{x,y,size:sz,font,color:rgb(0,0,0)})
t('3640', 380, 120)   // horizontal known dim under facade
t('2730', 610, 270)   // vertical
t('1820', 270, 130)
doc.setTitle('test elevation')
const bytes = await doc.save()
writeFileSync('test/sample.pdf', bytes)
console.log('wrote test/sample.pdf', bytes.length, 'bytes')
