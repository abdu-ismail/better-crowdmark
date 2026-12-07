// Minimal image-only PDF 1.4 encoder. No remote code or dependencies.
(function(root) {
  function buildPDF(pages) {
    if (!pages.length) throw Error('No pages to export');
    const encoder = new TextEncoder(), parts=[], offsets=[0];
    let length=0;
    function add(x) { const b=typeof x==='string'?encoder.encode(x):x; parts.push(b); length+=b.length; }
    function object(id, body, stream) {
      offsets[id]=length; add(id+' 0 obj\n'+body);
      if(stream){add('\nstream\n');add(stream);add('\nendstream');}
      add('\nendobj\n');
    }
    add('%PDF-1.4\n% image document\n');
    object(1,'<< /Type /Catalog /Pages 2 0 R >>');
    object(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
    pages.forEach((p,i)=>{
      const id=3+i*3, w=612, h=612*p.height/p.width;
      const jpeg=p.jpeg;
      object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+w+' '+h.toFixed(3)+'] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
      object(id+1,'<< /Type /XObject /Subtype /Image /Width '+p.width+' /Height '+p.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>',jpeg);
      const commands=encoder.encode('q\n'+w+' 0 0 '+h.toFixed(3)+' 0 0 cm\n/Im0 Do\nQ\n');
      object(id+2,'<< /Length '+commands.length+' >>',commands);
    });
    const start=length;
    add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    offsets.slice(1).forEach(o=>add(String(o).padStart(10,'0')+' 00000 n \n'));
    add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }
  root.CBFPDF={buildPDF};
})(globalThis);
