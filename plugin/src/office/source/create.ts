import { openZip, writeZip } from '../ooxml/zip';

const encoder = new TextEncoder();
const mainType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';
const templateType = mainType.replace('presentation.main','template.main');

export function fromTemplate(bytes: Uint8Array): Uint8Array {
  const zip = openZip(bytes);
  const part = '[Content_Types].xml';
  const types = new TextDecoder('utf-8',{fatal:true}).decode(zip.read(part) ?? new Uint8Array());
  if (!zip.has('ppt/presentation.xml') || (!types.includes(templateType) && !types.includes(mainType)))
    throw new Error('프레젠테이션 템플릿을 선택하세요.');
  return writeZip(zip,new Map([[part,encoder.encode(types.replace(templateType,mainType))]]));
}

export function blankPresentation(): Uint8Array {
  const ns = 'http://schemas.openxmlformats.org/';
  const rel = ns+'officeDocument/2006/relationships';
  const attrs = 'xmlns:p="'+ns+'presentationml/2006/main" xmlns:a="'+ns+'drawingml/2006/main" xmlns:r="'+rel+'"';
  const files = new Map<string,Uint8Array>();
  function add(path:string, xml:string) {
    files.set(path,encoder.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+xml));
  }
  function relations(path:string, entries:string[][]) {
    add(path,'<Relationships xmlns="'+ns+'package/2006/relationships">'+entries.map(([type,target],i)=>
      '<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>');
  }
  const types = {
    'presentation.xml': mainType,
    'slideMasters/slideMaster1.xml':'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
    'slideLayouts/slideLayout1.xml':'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml',
    'slides/slide1.xml':'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
    'theme/theme1.xml':'application/vnd.openxmlformats-officedocument.theme+xml',
  };
  add('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+Object.entries(types).map(([path,type])=>
      '<Override PartName="/ppt/'+path+'" ContentType="'+type+'"/>').join('')+'</Types>');
  relations('_rels/.rels',[['officeDocument','ppt/presentation.xml']]);
  relations('ppt/_rels/presentation.xml.rels',[['slideMaster','slideMasters/slideMaster1.xml'],['slide','slides/slide1.xml']]);
  relations('ppt/slideMasters/_rels/slideMaster1.xml.rels',[['slideLayout','../slideLayouts/slideLayout1.xml'],['theme','../theme/theme1.xml']]);
  relations('ppt/slideLayouts/_rels/slideLayout1.xml.rels',[['slideMaster','../slideMasters/slideMaster1.xml']]);
  relations('ppt/slides/_rels/slide1.xml.rels',[['slideLayout','../slideLayouts/slideLayout1.xml']]);
  add('ppt/presentation.xml','<p:presentation '+attrs+'><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'+
    '<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/>'+
    '<p:notesSz cx="6858000" cy="9144000"/></p:presentation>');
  const tree = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>';
  add('ppt/slides/slide1.xml','<p:sld '+attrs+'><p:cSld>'+tree+'</p:cSld></p:sld>');
  add('ppt/slideLayouts/slideLayout1.xml','<p:sldLayout '+attrs+' type="blank" preserve="1"><p:cSld name="빈 화면">'+tree+'</p:cSld></p:sldLayout>');
  add('ppt/slideMasters/slideMaster1.xml','<p:sldMaster '+attrs+'><p:cSld>'+tree+'</p:cSld>'+
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'+
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>');
  const colors = {dk1:'000000',lt1:'FFFFFF',dk2:'243650',lt2:'EFF2F6',accent1:'3366CC',accent2:'DB7043',accent3:'469876',
    accent4:'8064A2',accent5:'32A4C4',accent6:'F0AD4E',hlink:'205ABC',folHlink:'73599E'};
  const fonts = '<a:latin typeface="Arial"/><a:ea typeface="맑은 고딕"/><a:cs typeface="Arial"/>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  add('ppt/theme/theme1.xml','<a:theme '+attrs+' name="기본"><a:themeElements><a:clrScheme name="기본">'+
    Object.entries(colors).map(([k,v])=>'<a:'+k+'><a:srgbClr val="'+v+'"/></a:'+k+'>').join('')+
    '</a:clrScheme><a:fontScheme name="기본"><a:majorFont>'+fonts+'</a:majorFont><a:minorFont>'+fonts+'</a:minorFont></a:fontScheme>'+
    '<a:fmtScheme name="기본"><a:fillStyleLst>'+fill.repeat(3)+'</a:fillStyleLst><a:lnStyleLst>'+('<a:ln>'+fill+'</a:ln>').repeat(3)+
    '</a:lnStyleLst><a:effectStyleLst>'+'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)+
    '</a:effectStyleLst><a:bgFillStyleLst>'+fill.repeat(3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>');
  return writeZip(null,files);
}
