import { openZip, writeZip } from '../../src/office/ooxml/zip';
import { blankPresentation } from '../../src/office/source/create';

export function scatterFixture() {
  const zip = openZip(blankPresentation());
  const changes = new Map<string,Uint8Array>();
  const add = (name:string, content:string) => changes.set(name,new TextEncoder().encode(content));
  const insert = (path:string, end:string, fragment:string) =>
    add(path,new TextDecoder().decode(zip.read(path)!).replace(end,fragment+end));
  const ns = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart';
  insert('[Content_Types].xml','</Types>','<Override PartName="/ppt/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>');
  insert('ppt/slides/_rels/slide1.xml.rels','</Relationships>',`<Relationship Id="rId2" Type="${rel}" Target="../charts/chart1.xml"/>`);
  insert('ppt/slides/slide1.xml','</p:spTree>',`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="XY"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
    <p:xfrm><a:off x="0" y="0"/><a:ext cx="9144000" cy="5143500"/></p:xfrm>
    <a:graphic><a:graphicData uri="${ns}"><c:chart xmlns:c="${ns}" r:id="rId2"/></a:graphicData></a:graphic></p:graphicFrame>`);
  const points = (a:number,b:number) => `<c:numLit><c:ptCount val="2"/><c:pt idx="0"><c:v>${a}</c:v></c:pt><c:pt idx="1"><c:v>${b}</c:v></c:pt></c:numLit>`;
  const series = (i:number,x:number,y:number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:xVal>${points(1,x)}</c:xVal><c:yVal>${points(y,y+1)}</c:yVal></c:ser>`;
  const axis = (id:number,pos:string) => `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:axPos val="${pos}"/><c:crossAx val="${3-id}"/></c:valAx>`;
  add('ppt/charts/chart1.xml',`<c:chartSpace xmlns:c="${ns}"><c:chart><c:plotArea><c:scatterChart><c:scatterStyle val="marker"/>
    ${series(0,2,6)}${series(1,4,2)}<c:axId val="1"/><c:axId val="2"/></c:scatterChart>${axis(1,'b')}${axis(2,'l')}</c:plotArea></c:chart></c:chartSpace>`);
  return writeZip(zip,changes);
}
