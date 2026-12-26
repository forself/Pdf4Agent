/** Operations that serve agents: staged equivalents of the web's interactive steps.
 *  Pure data. The catalog, the runtime and MCP all read these definitions. */
export const videoTypes=['video/mp4','video/quicktime','video/webm','video/x-matroska','video/ogg','video/x-msvideo'];
/** Container signature. A file name alone never makes a file a video. */
export function videoType(name,head) {
  const text=String.fromCharCode(...head.subarray(0,12)), ext=name.split('.').pop().toLowerCase();
  if (text.slice(4,8)==='ftyp') return text.slice(8,12)==='qt  '?'video/quicktime':'video/mp4';
  // Older QuickTime files start directly with one of these atoms.
  if (['moov','mdat','wide','free','skip'].includes(text.slice(4,8)) && ['mov','mp4','m4v','qt'].includes(ext)) return 'video/quicktime';
  if (head[0]===0x1a && head[1]===0x45 && head[2]===0xdf && head[3]===0xa3) return ext==='mkv'?'video/x-matroska':'video/webm';
  if (text.startsWith('OggS') && ['ogv','ogg'].includes(ext)) return 'video/ogg';
  if (text.startsWith('RIFF') && text.slice(8,12)==='AVI ') return 'video/x-msvideo';
}
export const bookSpread={
  type:'object',additionalProperties:false,
  properties:{
    spine:{type:'integer',minimum:15,maximum:85,default:50,description:'Position of the gutter as a percentage of the width.'},
    rtl:{type:'boolean',default:false,description:'Put the right-hand page first, as in vertical Chinese and Japanese books.'}
  },
  description:'Split every photo or video page into two pages at the gutter of an open book. Pass {} for the middle.'
};
const locale={type:'string',enum:['en','zh-TW','ja'],default:'en',description:'Progress and error language.'};

const languages=['zh-Hant','en','ja'], images=['image/png','image/jpeg'];
const rectangle=(most,description)=>({type:'object',additionalProperties:false,required:['x','y','width','height'],description,properties:{
  x:{type:'number',minimum:0,maximum:most},y:{type:'number',minimum:0,maximum:most},
  width:{type:'number',exclusiveMinimum:0,maximum:most},height:{type:'number',exclusiveMinimum:0,maximum:most}}});
const area=rectangle(100,'Percent of the displayed page, from its top left.'), points=rectangle(14400);
const item={page:{type:'integer',minimum:1},block:{type:'integer',minimum:1,description:'Item number on the page. Leave out for a reflow project.'}};
const context={type:'string',maxLength:2,default:'',description:'Apply only after or before this one character.'};
const rule={type:'object',additionalProperties:false,required:['from','to'],properties:{
  from:{type:'string',minLength:1,maxLength:32},to:{type:'string',maxLength:32,description:'Must have the same number of characters as from.'},left:context,right:context}};
const secret=description=>({type:'string',minLength:1,maxLength:4096,writeOnly:true,description});
export const translationBackend={ type:'string', enum:['auto','gpu','cpu'], default:'auto', description:'Local translation. Auto and cpu use the CPU. The gpu option requests hybrid WebGPU with automatic CPU fallback.' };
const pack={type:'object',additionalProperties:false,required:['name','bytes'],description:'Local Pdf4Agent-translation.zip. Also needed to write a Japanese PDF.',properties:{
  name:{type:'string',minLength:1,maxLength:255},bytes:{type:'object',description:'A local File or Blob containing Pdf4Agent-translation.zip (maximum 256 MiB).'}}};

export function agentOperations(LIMITS,file) {
  const op=({id,title,description,inputTypes,outputTypes,minFiles=1,maxFiles=1,maxFileBytes=LIMITS.maxFileBytes,properties,required,requires=['core'],...rest})=>{
    const optionsSchema={type:'object',additionalProperties:false,properties:{...properties,locale},...(required?{required}:{})};
    return {id,title,description,engine:'ops',requires,inputTypes,outputTypes,
      fileConstraints:{minFiles,maxFiles,maxFileBytes,maxTotalBytes:LIMITS.maxTotalBytes},optionsSchema,
      inputSchema:{type:'object',additionalProperties:false,required:['tool','files',...(required?['options']:[])],
        properties:{tool:{const:id},files:{type:'array',minItems:minFiles,maxItems:maxFiles,items:{$ref:'#/$defs/file'}},options:optionsSchema},$defs:{file}},...rest};
  };
  return [
    op({
      id:'video-pages',title:'Pages from a video',
      description:'Find the steady pages in a video of someone turning pages and return each one as a JPEG with its time and quality warnings. '+
        'Set frames to get the alternative frames of a page, or times to capture exact moments. To build a PDF straight from a video, pass it to scan instead. '+
        'To choose pages first, use this tool, then pass the JPEGs you keep to scan, or to ocr after scan.',
      inputTypes:videoTypes,outputTypes:['image/jpeg'],acceptsVideo:true,maxFileBytes:LIMITS.maxVideoBytes,
      properties:{
        frames:{type:'string',enum:['best','flagged','all'],default:'best',description:'best returns one frame per page. flagged adds up to five alternatives for pages with a warning. all adds them for every page.'},
        times:{type:'array',minItems:1,maxItems:200,items:{type:'number',minimum:0,maximum:86400},description:'Exact moments in seconds. Replaces automatic page detection.'},
        handCheck:{type:'boolean',default:false,description:'Score each returned page for a visible hand with the local palm model. A score of 0.55 or more adds a warning.'},
        bookSpread
      }
    }),
    op({
      id:'view',title:'Look at pages or pictures',
      description:'Render up to 6 PDF pages, or PNG/JPEG files, as pictures to look at. Set grid to draw percentage lines that match the x, y, width and height options of edit, sign, redact and edit-blocks areas. Set region to zoom in. '+
        'Only useful to a caller that can see images. To work from text instead, use read-blocks, extract-text, ocr, analyze-images or inspect.',
      vision:'required',inputTypes:['application/pdf',...images],outputTypes:['image/jpeg'],maxFiles:6,
      properties:{
        pages:{type:'string',maxLength:200,default:'1',description:'1-based PDF pages, e.g. 1-3,5. At most 6.'},
        region:{...area,description:'Part of the page to enlarge, in percent from the top left.'},
        grid:{type:'boolean',default:false,description:'Draw labelled percentage lines.'},
        maxEdge:{type:'integer',minimum:256,maximum:2400,default:1200,description:'Longest side of each picture in pixels.'}
      }
    }),
    op({
      id:'analyze-images',title:'Measure photos for scan and images',
      description:'Find the paper corners in photos and the gaps between pages in long pictures or contact sheets. Returns numbers only, in the form that scan (corners) and images (imageCuts) accept, so no picture has to be looked at.',
      inputTypes:images,outputTypes:[],maxFiles:LIMITS.maxFiles,maxFileBytes:LIMITS.maxAttachmentBytes,
      properties:{detect:{type:'string',enum:['both','paper','cuts'],default:'both'}}
    }),
    op({
      id:'read-blocks',title:'Read text and picture blocks',
      description:'List every text and picture block on PDF pages with its id, position, text, size and colour. Use the ids with edit-blocks to replace, move or delete them.',
      inputTypes:['application/pdf'],outputTypes:[],
      properties:{pages:{type:'string',maxLength:4096,default:'1',description:'1-based pages, e.g. 1-3,5. Empty means every page.'}}
    }),
    op({
      id:'edit-blocks',title:'Edit text and picture blocks',
      description:'Change blocks found by read-blocks: replace text, replace a picture, move or resize a block, or delete it. Pass the PDF first, then any PNG/JPEG files. '+
        'Positions are PDF points from the top left of the displayed page. Unchanged pages keep their original content.',
      vision:'conditional',inputTypes:['application/pdf',...images],outputTypes:['application/pdf'],maxFiles:LIMITS.maxFiles,
      required:['edits'],
      properties:{edits:{type:'array',minItems:1,maxItems:2000,items:{type:'object',additionalProperties:false,required:['page','action'],properties:{
        page:{type:'integer',minimum:1},
        action:{type:'string',enum:['text','image','move','delete'],description:'text writes new text, image places a picture, move changes position or size, delete removes the block.'},
        id:{type:'string',maxLength:40,description:'Block id from read-blocks.'},
        area:{...points,description:'Instead of id: a rectangle to cover and replace, for scans. The page becomes an image.'},
        box:{...points,description:'New position and size. Defaults to the original place.'},
        text:{type:'string',maxLength:100000},
        image:{type:'integer',minimum:2,maximum:LIMITS.maxFiles,description:'1-based number of the PNG/JPEG in the inputs. The PDF is 1.'},
        fit:{type:'string',enum:['contain','cover','stretch']},
        fontSize:{type:'number',minimum:1,maximum:720},color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},
        background:{type:'string',pattern:'^#[0-9a-fA-F]{6}$',description:'Colour that covers an area. White when omitted.'}
      }}}}
    }),
    op({
      id:'ocr-review',title:'Review handwriting corrections',
      description:'Continue from ocr with reviewCorrections=true. Pass its ocr-review-scan.pdf and ocr-review.json. Undo or restore single corrections, or rewrite lines, and get a new searchable PDF. dictionaryTerms in the result can be taught with handwriting-dictionary.',
      inputTypes:['application/pdf','application/json'],outputTypes:['application/pdf','application/json'],minFiles:2,maxFiles:2,requires:['packs'],
      properties:{
        revert:{type:'array',maxItems:10000,default:[],items:{type:'string',maxLength:40},description:'Correction ids to undo, restoring what was recognized.'},
        apply:{type:'array',maxItems:10000,default:[],items:{type:'string',maxLength:40},description:'Correction ids to apply again.'},
        lines:{type:'array',maxItems:10000,default:[],items:{type:'object',additionalProperties:false,required:['page','line','text'],properties:{
          page:{type:'integer',minimum:1},line:{type:'integer',minimum:1},text:{type:'string',minLength:1,maxLength:5000,description:'The whole line. It must have the same number of characters.'}}}}
      }
    }),
    op({
      id:'handwriting-dictionary',title:'Edit the handwriting dictionary',
      description:'List, add or remove personal correction rules for handwriting OCR. Pass an existing dictionary JSON, or no input to start one. Use the result as dictionaryFile in ocr or workflow, or import it on the web.',
      inputTypes:['application/json'],outputTypes:['application/json'],minFiles:0,maxFiles:1,maxFileBytes:1048576,requires:['packs'],
      properties:{add:{type:'array',maxItems:2000,default:[],items:rule},remove:{type:'array',maxItems:2000,default:[],items:rule}}
    }),
    op({
      id:'translation-project',title:'Start a translation project',
      description:'Open a PDF or a UTF-8 text file for translation and save an editable .p4a project, which the web can also open. Pass translationPack to translate with the local model. '+
        'Without it, the project lists the source text and you supply the translations with translation-edit. A second input may be a translation library JSON whose memories are reused.',
      inputTypes:['application/pdf','text/plain','application/json'],outputTypes:['application/zip'],maxFiles:2,requires:['packs'],required:['source','target'],
      properties:{
        source:{type:'string',enum:languages},target:{type:'string',enum:languages},
        layout:{type:'string',enum:['reflow','preserve'],default:'reflow',description:'preserve replaces each text item in place on the original pages. reflow translates page by page into a new document.'},
        ocr:{type:'boolean',default:true,description:'Read scanned pages with local OCR.'},
        bilingual:{type:'boolean',default:true,description:'Include the source text in reflowed PDF and TXT exports.'},
        backend:translationBackend,translationPack:pack,password:secret('Protect the project with this password.')
      }
    }),
    op({
      id:'translation-edit',title:'Edit and export a translation project',
      description:'Change translations or source text, keep items untranslated, move or resize them, add regions the reader missed, apply glossary terms and memories, check the result, and export PDF, TXT, JSON or the library. '+
        'Pass the .p4a first and optionally a translation library JSON to merge. Writes a new project file on every change; go back to an earlier file to undo.',
      vision:'conditional',inputTypes:['application/zip','application/json'],outputTypes:['application/zip','application/pdf','text/plain','application/json'],maxFiles:2,requires:['packs'],
      properties:{
        edits:{type:'array',maxItems:25000,default:[],items:{type:'object',additionalProperties:false,required:['page'],properties:{
          ...item,translation:{type:'string',maxLength:1500000},source:{type:'string',maxLength:20000,description:'Correct the recognized source. Clears the translation unless you pass one.'},
          keep:{type:'boolean',description:'Leave the original text in place.'},
          placement:{type:'object',additionalProperties:false,description:'Points to the right and down from the original place, and the font size.',properties:{
            right:{type:'number',minimum:-50000,maximum:50000},down:{type:'number',minimum:-50000,maximum:50000},size:{type:'number',minimum:1,maximum:720}}},
          remember:{type:'boolean',default:false,description:'Also store this pair as a translation memory.'}}}},
        regions:{type:'array',maxItems:200,default:[],description:'Text that was not extracted, such as text inside a picture. The region is read with OCR unless you pass text.',items:{type:'object',additionalProperties:false,required:['page','area'],properties:{
          page:{type:'integer',minimum:1},area,text:{type:'string',maxLength:20000},translation:{type:'string',maxLength:3000}}}},
        remove:{type:'array',maxItems:200,default:[],description:'Added regions to remove.',items:{type:'object',additionalProperties:false,required:['page','block'],properties:item}},
        terms:{type:'array',maxItems:2000,default:[],description:'Glossary terms to store and apply to the whole document. previous is the wording to replace in existing translations.',items:{type:'object',additionalProperties:false,required:['source','target'],properties:{
          source:{type:'string',minLength:1,maxLength:160},target:{type:'string',minLength:1,maxLength:3000},previous:{type:'string',maxLength:3000}}}},
        reuseMemories:{type:'boolean',default:false,description:'Fill in translations from stored memories.'},
        includeEdited:{type:'boolean',default:false,description:'Let terms and memories change items that were edited by hand.'},
        translate:{type:'boolean',default:false,description:'Translate the items that have no translation yet with translationPack.'},
        check:{type:'boolean',default:false,description:'Report missing text, changed numbers, dates, units, names, negation, inconsistent terms, overlaps and text that does not fit.'},
        list:{type:'boolean',default:false,description:'List every item in the result, not only the changed ones.'},
        export:{type:'string',enum:['none','pdf','txt','json','library'],default:'none'},
        bilingual:{type:'boolean',description:'Change the setting saved in the project.'},
        backend:translationBackend,translationPack:pack,password:secret('Password of a protected project.'),
        newPassword:{type:'string',maxLength:4096,writeOnly:true,description:'Change the password. An empty string removes the protection.'}
      }
    }),
    op({
      id:'library-update',title:'Update a document library',
      description:'Create or change a searchable library file (.p4adb), the same format as the backup of the web knowledge base. Pass the library, if there is one, together with the PDF, TXT or Markdown files to add. Scans need ocr first. The original library file is not changed.',
      inputTypes:['application/octet-stream','application/pdf','text/plain','text/markdown'],outputTypes:['application/octet-stream'],maxFiles:LIMITS.maxFiles,maxFileBytes:LIMITS.maxLibraryBytes,
      properties:{
        remove:{type:'array',maxItems:2000,default:[],items:{type:'string',maxLength:32},description:'Document ids to remove.'},
        learn:{type:'array',maxItems:2000,default:[],description:'OCR correction rules to store.',items:{type:'object',additionalProperties:false,required:['from','to'],properties:{from:{type:'string',minLength:1,maxLength:128},to:{type:'string',minLength:1,maxLength:128}}}},
        forget:{type:'array',maxItems:2000,default:[],items:{type:'string',maxLength:128},description:'The from text of correction rules to delete.'},
        password:secret('Password of the library, also used for the new file.'),
        newPassword:{type:'string',maxLength:4096,writeOnly:true,description:'Change the password. An empty string removes it.'}
      }
    }),
    op({
      id:'library-query',title:'Search a document library',
      description:'Search a .p4adb library. search finds passages by keyword or by similar meaning. passages returns the best excerpts for a question, so that you can answer it with sources. '+
        'similar lists related documents, read returns the full text, export returns the original file, correct applies the stored OCR rules to query, and list shows documents, categories and rules.',
      inputTypes:['application/octet-stream'],outputTypes:['application/pdf','text/plain','text/markdown'],maxFileBytes:LIMITS.maxLibraryBytes,required:['action'],
      properties:{
        action:{type:'string',enum:['list','search','passages','similar','read','export','correct']},
        query:{type:'string',maxLength:100000,description:'Search words or a question, at most 128 characters. For correct, the text to correct.'},
        mode:{type:'string',enum:['hybrid','text','vector'],default:'hybrid'},
        category:{type:'string',maxLength:100,description:'Limit to one category from list.'},
        document:{type:'string',maxLength:32,description:'Document id.'},
        limit:{type:'integer',minimum:1,maximum:200,default:20},
        password:secret('Password of a protected library.')
      }
    }),
  ];
}
