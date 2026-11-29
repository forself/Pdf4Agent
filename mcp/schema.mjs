/** Bounded validation for the locally generated catalog's JSON Schema 2020-12 vocabulary.
 * No remote refs, code generation, defaults mutation, or user-supplied schemas. */
export function validate(value,schema,location='arguments',root=schema,budget={n:0},depth=0){
  if(++budget.n>200000||depth>32)throw new Error('Arguments exceed validation complexity limits.');
  if(schema===true)return;if(schema===false)throw new Error(`${location} is not allowed.`);
  if(schema.$ref){if(!schema.$ref.startsWith('#/'))throw new Error('External schema references are disabled.');const ref=schema.$ref.slice(2).split('/').reduce((node,key)=>node?.[key.replace(/~1/g,'/').replace(/~0/g,'~')],root);if(!ref)throw new Error('Unresolved local schema reference.');validate(value,ref,location,root,budget,depth+1);}
  const sub=(v,s,p=location)=>validate(v,s,p,root,budget,depth+1);
  const matches=s=>{try{sub(value,s);return true;}catch{return false;}};
  if(schema.const!==undefined&&JSON.stringify(value)!==JSON.stringify(schema.const))throw new Error(`${location} has an invalid constant value.`);
  if(schema.enum&&!schema.enum.some(item=>JSON.stringify(value)===JSON.stringify(item)))throw new Error(`${location} must be one of: ${schema.enum.map(v=>JSON.stringify(v)).join(', ')}.`);
  if(schema.type){const types=Array.isArray(schema.type)?schema.type:[schema.type];if(!types.some(t=>t==='null'?value===null:t==='array'?Array.isArray(value):t==='object'?value!==null&&typeof value==='object'&&!Array.isArray(value):t==='integer'?Number.isSafeInteger(value):t==='number'?typeof value==='number'&&Number.isFinite(value):typeof value===t))throw new Error(`${location} must have type ${types.join(' or ')}.`);}
  if(typeof value==='string'){
    const length=Array.from(value).length;
    if(schema.minLength!==undefined&&length<schema.minLength||schema.maxLength!==undefined&&length>schema.maxLength)throw new Error(`${location} has an invalid length.`);
    if(schema.pattern&&!new RegExp(schema.pattern,'u').test(value))throw new Error(`${location} has an invalid format.`);
  }
  if(typeof value==='number'){
    if(schema.minimum!==undefined&&value<schema.minimum||schema.maximum!==undefined&&value>schema.maximum||schema.exclusiveMinimum!==undefined&&value<=schema.exclusiveMinimum||schema.exclusiveMaximum!==undefined&&value>=schema.exclusiveMaximum)throw new Error(`${location} is outside its allowed bounds.`);
    if(schema.multipleOf&&Math.abs(value/schema.multipleOf-Math.round(value/schema.multipleOf))>1e-9)throw new Error(`${location} has an invalid numeric step.`);
  }
  if(Array.isArray(value)){
    if(schema.minItems!==undefined&&value.length<schema.minItems||schema.maxItems!==undefined&&value.length>schema.maxItems)throw new Error(`${location} has an invalid number of items.`);
    if(schema.uniqueItems&&new Set(value.map(v=>JSON.stringify(v))).size!==value.length)throw new Error(`${location} must not contain duplicates.`);
    if(schema.items)value.forEach((v,i)=>sub(v,schema.items,`${location}[${i}]`));
  }else if(value!==null&&typeof value==='object'){
    const keys=Object.keys(value);
    if(schema.maxProperties!==undefined&&keys.length>schema.maxProperties)throw new Error(`${location} has too many properties.`);
    for(const key of schema.required||[])if(!Object.hasOwn(value,key))throw new Error(`${location}.${key} is required.`);
    for(const key of keys){if(Object.hasOwn(schema.properties||{},key))sub(value[key],schema.properties[key],`${location}.${key}`);else if(schema.additionalProperties===false)throw new Error(`${location}.${key} is not supported.`);else if(schema.additionalProperties&&typeof schema.additionalProperties==='object')sub(value[key],schema.additionalProperties,`${location}.${key}`);}
  }
  for(const s of schema.allOf||[])sub(value,s);
  if(schema.anyOf&&!schema.anyOf.some(matches))throw new Error(`${location} does not match an allowed shape.`);
  if(schema.oneOf&&schema.oneOf.filter(matches).length!==1)throw new Error(`${location} must match exactly one allowed shape.`);
  if(schema.not&&matches(schema.not))throw new Error(`${location} matches a forbidden shape.`);
  if(schema.if){if(matches(schema.if)){if(schema.then)sub(value,schema.then);}else if(schema.else)sub(value,schema.else);}
}
