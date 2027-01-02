(()=>{"use strict";(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,68750,a=>{var b=a.i(94359),c=a.i(31320);let d={};a.s(["f",0,function(a,e,f){let g=0x811c9dc5;for(let b=0;b<e;b++)g^=a[b].uid,g=Math.imul(g,0x1000193)>>>0;return d[g]||function(a,e,f,g){let h={},i=0;for(let b=0;b<g;b++){let d=b<e?a[b]:c.f.EMPTY.source;h[i++]=d.source,h[i++]=d.style}let j=new b.f(h);return d[f]=j,j}(a,e,g,f)}])},87323,18102,96108,28028,45284,a=>{var b,c=a.i(24314);class d{constructor(a){"number"==typeof a?this.rawBinaryData=new ArrayBuffer(a):a instanceof Uint8Array?this.rawBinaryData=a.buffer:this.rawBinaryData=a,this.uint32View=new Uint32Array(this.rawBinaryData),this.float32View=new Float32Array(this.rawBinaryData),this.size=this.rawBinaryData.byteLength}get int8View(){return this._int8View||(this._int8View=new Int8Array(this.rawBinaryData)),this._int8View}get uint8View(){return this._uint8View||(this._uint8View=new Uint8Array(this.rawBinaryData)),this._uint8View}get int16View(){return this._int16View||(this._int16View=new Int16Array(this.rawBinaryData)),this._int16View}get int32View(){return this._int32View||(this._int32View=new Int32Array(this.rawBinaryData)),this._int32View}get float64View(){return this._float64Array||(this._float64Array=new Float64Array(this.rawBinaryData)),this._float64Array}get bigUint64View(){return this._bigUint64Array||(this._bigUint64Array=new BigUint64Array(this.rawBinaryData)),this._bigUint64Array}view(a){return this[`${a}View`]}destroy(){this.rawBinaryData=null,this.uint32View=null,this.float32View=null,this.uint16View=null,this._int8View=null,this._uint8View=null,this._int16View=null,this._int32View=null,this._float64Array=null,this._bigUint64Array=null}static sizeOf(a){switch(a){case"int8":case"uint8":return 1;case"int16":case"uint16":return 2;case"int32":case"uint32":case"float32":return 4;default:throw Error(`${a} isn't a valid view type`)}}}var e=a.i(49864),f=a.i(48446);function g(a,b,c,d){if(c??(c=0),d??(d=Math.min(a.byteLength-c,b.byteLength)),7&c||7&d)if(3&c||3&d)new Uint8Array(b).set(new Uint8Array(a,c,d));else{let e=d/4;new Float32Array(b,0,e).set(new Float32Array(a,c,e))}else{let e=d/8;new Float64Array(b,0,e).set(new Float64Array(a,c,e))}}a.s(["f",0,g],18102);let h={normal:"normal-npm",add:"add-npm",screen:"screen-npm"};var i=((b=i||{})[b.DISABLED=0]="DISABLED",b[b.RENDERING_MASK_ADD=1]="RENDERING_MASK_ADD",b[b.MASK_ACTIVE=2]="MASK_ACTIVE",b[b.INVERSE_MASK_ACTIVE=3]="INVERSE_MASK_ACTIVE",b[b.RENDERING_MASK_REMOVE=4]="RENDERING_MASK_REMOVE",b[b.NONE=5]="NONE",b);function j(a,b){return"no-premultiply-alpha"===b.alphaMode&&h[a]||a}a.s(["U",0,i,"q",0,h],96108);var k=a.i(29281);function l(a,b){if(0===a)throw Error("Invalid value of `0` passed to `checkMaxIfStatementsInShader`");let c=b.createShader(b.FRAGMENT_SHADER);try{for(;;){let d="precision mediump float;\nvoid main(void){\nfloat test = 0.1;\n%forloop%\ngl_FragColor = vec4(0.0);\n}".replace(/%forloop%/gi,function(a){let b="";for(let c=0;c<a;++c)c>0&&(b+="\nelse "),c<a-1&&(b+=`if(test == ${c}.0){}`);return b}(a));if(b.shaderSource(c,d),b.compileShader(c),b.getShaderParameter(c,b.COMPILE_STATUS))break;a=a/2|0}}finally{b.deleteShader(c)}return a}a.s(["f",0,l],28028);let m=null;class n{constructor(){this.ids=Object.create(null),this.textures=[],this.count=0}clear(){for(let a=0;a<this.count;a++){let b=this.textures[a];this.textures[a]=null,this.ids[b.uid]=null}this.count=0}}class o{constructor(){this.renderPipeId="batch",this.action="startBatch",this.start=0,this.size=0,this.textures=new n,this.blendMode="normal",this.topology="triangle-strip",this.canBundle=!0}destroy(){this.textures=null,this.gpuBindGroup=null,this.bindGroup=null,this.batcher=null,this.elements=null}}let p=[],q=0;function r(){return q>0?p[--q]:new o}function s(a){a.elements=null,p[q++]=a}f.f.register({clear:()=>{if(p.length>0)for(let a of p)a&&a.destroy();p.length=0,q=0}});let t=0,u=class a{constructor(b){this.uid=(0,c.f)("batcher"),this.dirty=!0,this.batchIndex=0,this.batches=[],this._elements=[],(b={...a.defaultOptions,...b}).maxTextures||((0,e.K)("v8.8.0","maxTextures is a required option for Batcher now, please pass it in the options"),b.maxTextures=function(){if(m)return m;let a=(0,k.f)();return m=l(m=a.getParameter(a.MAX_TEXTURE_IMAGE_UNITS),a),a.getExtension("WEBGL_lose_context")?.loseContext(),m}());let{maxTextures:f,attributesInitialSize:g,indicesInitialSize:h}=b;this.attributeBuffer=new d(4*g),this.indexBuffer=new Uint16Array(h),this.maxTextures=f}begin(){this.elementSize=0,this.elementStart=0,this.indexSize=0,this.attributeSize=0;for(let a=0;a<this.batchIndex;a++)s(this.batches[a]);this.batchIndex=0,this._batchIndexStart=0,this._batchIndexSize=0,this.dirty=!0}add(a){this._elements[this.elementSize++]=a,a._indexStart=this.indexSize,a._attributeStart=this.attributeSize,a._batcher=this,this.indexSize+=a.indexSize,this.attributeSize+=a.attributeSize*this.vertexSize}checkAndUpdateTexture(a,b){let c=a._batch.textures.ids[b._source.uid];return(!!c||0===c)&&(a._textureId=c,a.texture=b,!0)}updateElement(a){this.dirty=!0;let b=this.attributeBuffer;a.packAsQuad?this.packQuadAttributes(a,b.float32View,b.uint32View,a._attributeStart,a._textureId):this.packAttributes(a,b.float32View,b.uint32View,a._attributeStart,a._textureId)}break(a){let b=this._elements;if(!b[this.elementStart])return;let c=r(),d=c.textures;d.clear();let e=b[this.elementStart],f=j(e.blendMode,e.texture._source),g=e.topology;4*this.attributeSize>this.attributeBuffer.size&&this._resizeAttributeBuffer(4*this.attributeSize),this.indexSize>this.indexBuffer.length&&this._resizeIndexBuffer(this.indexSize);let h=this.attributeBuffer.float32View,i=this.attributeBuffer.uint32View,k=this.indexBuffer,l=this._batchIndexSize,m=this._batchIndexStart,n="startBatch",o=[],p=this.maxTextures;for(let e=this.elementStart;e<this.elementSize;++e){let q=b[e];b[e]=null;let s=q.texture._source,u=j(q.blendMode,s),v=f!==u||g!==q.topology;if(s._batchTick===t&&!v){q._textureId=s._textureBindLocation,l+=q.indexSize,q.packAsQuad?(this.packQuadAttributes(q,h,i,q._attributeStart,q._textureId),this.packQuadIndex(k,q._indexStart,q._attributeStart/this.vertexSize)):(this.packAttributes(q,h,i,q._attributeStart,q._textureId),this.packIndex(q,k,q._indexStart,q._attributeStart/this.vertexSize)),q._batch=c,o.push(q);continue}(d.count>=p||v)&&(this._finishBatch(c,m,l-m,d,f,g,a,n,o),n="renderBatch",m=l,f=u,g=q.topology,(d=(c=r()).textures).clear(),o=[],++t),s._batchTick=t,q._textureId=s._textureBindLocation=d.count,d.ids[s.uid]=d.count,d.textures[d.count++]=s,q._batch=c,o.push(q),l+=q.indexSize,q.packAsQuad?(this.packQuadAttributes(q,h,i,q._attributeStart,q._textureId),this.packQuadIndex(k,q._indexStart,q._attributeStart/this.vertexSize)):(this.packAttributes(q,h,i,q._attributeStart,q._textureId),this.packIndex(q,k,q._indexStart,q._attributeStart/this.vertexSize))}d.count>0&&(this._finishBatch(c,m,l-m,d,f,g,a,n,o),m=l,++t),this.elementStart=this.elementSize,this._batchIndexStart=m,this._batchIndexSize=l}_finishBatch(a,b,c,d,e,f,g,h,i){a.gpuBindGroup=null,a.bindGroup=null,a.action=h,a.batcher=this,a.textures=d,a.blendMode=e,a.topology=f,a.start=b,a.size=c,a.elements=i,++t,this.batches[this.batchIndex++]=a,g.add(a)}finish(a){this.break(a)}ensureAttributeBuffer(a){4*a<=this.attributeBuffer.size||this._resizeAttributeBuffer(4*a)}ensureIndexBuffer(a){a<=this.indexBuffer.length||this._resizeIndexBuffer(a)}_resizeAttributeBuffer(a){let b=new d(Math.max(a,2*this.attributeBuffer.size));g(this.attributeBuffer.rawBinaryData,b.rawBinaryData),this.attributeBuffer=b}_resizeIndexBuffer(a){let b=this.indexBuffer,c=Math.max(a,1.5*b.length),d=(c+=c%2)>65535?new Uint32Array(c):new Uint16Array(c);if(d.BYTES_PER_ELEMENT!==b.BYTES_PER_ELEMENT)for(let a=0;a<b.length;a++)d[a]=b[a];else g(b.buffer,d.buffer);this.indexBuffer=d}packQuadIndex(a,b,c){a[b]=c+0,a[b+1]=c+1,a[b+2]=c+2,a[b+3]=c+0,a[b+4]=c+2,a[b+5]=c+3}packIndex(a,b,c,d){let e=a.indices,f=a.indexSize,g=a.indexOffset,h=a.attributeOffset;for(let a=0;a<f;a++)b[c++]=d+e[a+g]-h}destroy(a={}){if(null!==this.batches){for(let a=0;a<this.batchIndex;a++)s(this.batches[a]);this.batches=null,this.geometry.destroy(!0),this.geometry=null,a.shader&&(this.shader?.destroy(),this.shader=null);for(let a=0;a<this._elements.length;a++)this._elements[a]&&(this._elements[a]._batch=null);this._elements=null,this.indexBuffer=null,this.attributeBuffer.destroy(),this.attributeBuffer=null}}};u.defaultOptions={maxTextures:null,attributesInitialSize:4,indicesInitialSize:6},a.s(["f",0,u],87323);var v=a.i(85465),w=a.i(64957),x=a.i(60406);let y=new Float32Array(1),z=new Uint32Array(1);class A extends x.f{constructor(){let a=new v.f({data:y,label:"attribute-batch-buffer",usage:w.f.VERTEX|w.f.COPY_DST,shrinkToFit:!1});super({attributes:{aPosition:{buffer:a,format:"float32x2",stride:24,offset:0},aUV:{buffer:a,format:"float32x2",stride:24,offset:8},aColor:{buffer:a,format:"unorm8x4",stride:24,offset:16},aTextureIdAndRound:{buffer:a,format:"uint16x2",stride:24,offset:20}},indexBuffer:new v.f({data:z,label:"index-batch-buffer",usage:w.f.INDEX|w.f.COPY_DST,shrinkToFit:!1})})}}a.s(["f",0,A],45284)},97828,a=>{var b=a.i(47760),c=a.i(87323),d=a.i(45284),e=a.i(81491),f=a.i(68372),g=a.i(94111),h=a.i(55443),i=a.i(77953),j=a.i(65654);class k extends j.f{constructor(a){super({glProgram:(0,e.L)({name:"batch",bits:[f.z,(0,g.k)(a),h.a]}),gpuProgram:(0,e.M)({name:"batch",bits:[f.O,(0,g.u)(a),h.Z]}),resources:{batchSamplers:(0,i.f)(a)}}),this.maxTextures=a}}let l=null,m=class a extends c.f{constructor(b){super(b),this.geometry=new d.f,this.name=a.extension.name,this.vertexSize=6,l??(l=new k(b.maxTextures)),this.shader=l}packAttributes(a,b,c,d,e){let f=e<<16|65535&a.roundPixels,g=a.transform,h=g.a,i=g.b,j=g.c,k=g.d,l=g.tx,m=g.ty,{positions:n,uvs:o}=a,p=a.color,q=a.attributeOffset,r=q+a.attributeSize;for(let a=q;a<r;a++){let e=2*a,g=n[e],q=n[e+1];b[d++]=h*g+j*q+l,b[d++]=k*q+i*g+m,b[d++]=o[e],b[d++]=o[e+1],c[d++]=p,c[d++]=f}}packQuadAttributes(a,b,c,d,e){let f=a.texture,g=a.transform,h=g.a,i=g.b,j=g.c,k=g.d,l=g.tx,m=g.ty,n=a.bounds,o=n.maxX,p=n.minX,q=n.maxY,r=n.minY,s=f.uvs,t=a.color,u=e<<16|65535&a.roundPixels;b[d+0]=h*p+j*r+l,b[d+1]=k*r+i*p+m,b[d+2]=s.x0,b[d+3]=s.y0,c[d+4]=t,c[d+5]=u,b[d+6]=h*o+j*r+l,b[d+7]=k*r+i*o+m,b[d+8]=s.x1,b[d+9]=s.y1,c[d+10]=t,c[d+11]=u,b[d+12]=h*o+j*q+l,b[d+13]=k*q+i*o+m,b[d+14]=s.x2,b[d+15]=s.y2,c[d+16]=t,c[d+17]=u,b[d+18]=h*p+j*q+l,b[d+19]=k*q+i*p+m,b[d+20]=s.x3,b[d+21]=s.y3,c[d+22]=t,c[d+23]=u}_updateMaxTextures(a){this.shader.maxTextures!==a&&(l=new k(a),this.shader=l)}destroy(){this.shader=null,super.destroy()}};m.extension={type:[b.x.Batcher],name:"default"},a.s(["f",0,m],97828)},81491,68372,94111,55443,a=>{var b=a.i(81107),c=a.i(27076),d=a.i(85830);function e(a,b,c){if(a)for(let e in a){let f=b[e.toLocaleLowerCase()];if(f){let b=a[e];"header"===e&&(b=b.replace(/@in\s+[^;]+;\s*/g,"").replace(/@out\s+[^;]+;\s*/g,"")),c&&f.push(`//----${c}----//`),f.push(b)}else(0,d.f)(`${e} placement hook does not exist in shader`)}}let f=/\{\{(.*?)\}\}/g;function g(a){let b={};return(a.match(f)?.map(a=>a.replace(/[{()}]/g,""))??[]).forEach(a=>{b[a]=[]}),b}function h(a,b){let c,d=/@in\s+([^;]+);/g;for(;null!==(c=d.exec(a));)b.push(c[1])}function i(a,b,c=!1){let d=[];h(b,d),a.forEach(a=>{a.header&&h(a.header,d)}),c&&d.sort();let e=d.map((a,b)=>`       @location(${b}) ${a},`).join("\n"),f=b.replace(/@in\s+[^;]+;\s*/g,"");return f.replace("{{in}}",`
${e}
`)}function j(a,b){let c,d=/@out\s+([^;]+);/g;for(;null!==(c=d.exec(a));)b.push(c[1])}function k(a,b){let c=a;for(let a in b){let d=b[a];c=d.join("\n").length?c.replace(`{{${a}}}`,`//-----${a} START-----//
${d.join("\n")}
//----${a} FINISH----//`):c.replace(`{{${a}}}`,"")}return c}let l=Object.create(null),m=new Map,n=0;function o(a,b){return b.map(a=>(m.has(a)||m.set(a,n++),m.get(a))).sort((a,b)=>a-b).join("-")+a.vertex+a.fragment}function p(a,b,c){let d=g(a),f=g(b);return c.forEach(a=>{e(a.vertex,d,a.name),e(a.fragment,f,a.name)}),{vertex:k(a,d),fragment:k(b,f)}}let q=`
    @in aPosition: vec2<f32>;
    @in aUV: vec2<f32>;

    @out @builtin(position) vPosition: vec4<f32>;
    @out vUV : vec2<f32>;
    @out vColor : vec4<f32>;

    {{header}}

    struct VSOutput {
        {{struct}}
    };

    @vertex
    fn main( {{in}} ) -> VSOutput {

        var worldTransformMatrix = globalUniforms.uWorldTransformMatrix;
        var modelMatrix = mat3x3<f32>(
            1.0, 0.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 0.0, 1.0
          );
        var position = aPosition;
        var uv = aUV;

        {{start}}

        vColor = vec4<f32>(1., 1., 1., 1.);

        {{main}}

        vUV = uv;

        var modelViewProjectionMatrix = globalUniforms.uProjectionMatrix * worldTransformMatrix * modelMatrix;

        vPosition =  vec4<f32>((modelViewProjectionMatrix *  vec3<f32>(position, 1.0)).xy, 0.0, 1.0);

        vColor *= globalUniforms.uWorldColorAlpha;

        {{end}}

        {{return}}
    };
`,r=`
    @in vUV : vec2<f32>;
    @in vColor : vec4<f32>;

    {{header}}

    @fragment
    fn main(
        {{in}}
      ) -> @location(0) vec4<f32> {

        {{start}}

        var outColor:vec4<f32>;

        {{main}}

        var finalColor:vec4<f32> = outColor * vColor;

        {{end}}

        return finalColor;
      };
`,s=`
    in vec2 aPosition;
    in vec2 aUV;

    out vec4 vColor;
    out vec2 vUV;

    {{header}}

    void main(void){

        mat3 worldTransformMatrix = uWorldTransformMatrix;
        mat3 modelMatrix = mat3(
            1.0, 0.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 0.0, 1.0
          );
        vec2 position = aPosition;
        vec2 uv = aUV;

        {{start}}

        vColor = vec4(1.);

        {{main}}

        vUV = uv;

        mat3 modelViewProjectionMatrix = uProjectionMatrix * worldTransformMatrix * modelMatrix;

        gl_Position = vec4((modelViewProjectionMatrix * vec3(position, 1.0)).xy, 0.0, 1.0);

        vColor *= uWorldColorAlpha;

        {{end}}
    }
`,t=`

    in vec4 vColor;
    in vec2 vUV;

    out vec4 finalColor;

    {{header}}

    void main(void) {

        {{start}}

        vec4 outColor;

        {{main}}

        finalColor = outColor * vColor;

        {{end}}
    }
`,u={name:"global-uniforms-bit",vertex:{header:`
        struct GlobalUniforms {
            uProjectionMatrix:mat3x3<f32>,
            uWorldTransformMatrix:mat3x3<f32>,
            uWorldColorAlpha: vec4<f32>,
            uResolution: vec2<f32>,
        }

        @group(0) @binding(0) var<uniform> globalUniforms : GlobalUniforms;
        `}},v={name:"global-uniforms-bit",vertex:{header:`
          uniform mat3 uProjectionMatrix;
          uniform mat3 uWorldTransformMatrix;
          uniform vec4 uWorldColorAlpha;
          uniform vec2 uResolution;
        `}};a.s(["L",0,function({bits:a,name:c}){return new b.f({name:c,...function({template:a,bits:b}){let c=o(a,b);return l[c]||(l[c]=p(a.vertex,a.fragment,b)),l[c]}({template:{vertex:s,fragment:t},bits:[v,...a]})})},"M",0,function({bits:a,name:b}){let d=function({template:a,bits:b}){let c=o(a,b);if(l[c])return l[c];let{vertex:d,fragment:e}=function(a,b){var c;let d,e,f,g,h,k=b.map(a=>a.vertex).filter(a=>!!a),l=b.map(a=>a.fragment).filter(a=>!!a),m=i(k,a.vertex,!0);return d=[],j(c=m,d),k.forEach(a=>{a.header&&j(a.header,d)}),e=0,f=d.sort().map(a=>a.indexOf("builtin")>-1?a:`@location(${e++}) ${a}`).join(",\n"),g=d.sort().map(a=>`       var ${a.replace(/@.*?\s+/g,"")};`).join("\n"),h=`return VSOutput(
            ${d.sort().map(a=>{let b;return` ${(b=/\b(\w+)\s*:/g.exec(a))?b[1]:""}`}).join(",\n")});`,{vertex:m=c.replace(/@out\s+[^;]+;\s*/g,"").replace("{{struct}}",`
${f}
`).replace("{{start}}",`
${g}
`).replace("{{return}}",`
${h}
`),fragment:i(l,a.fragment,!0)}}(a,b);return l[c]=p(d,e,b),l[c]}({template:{fragment:r,vertex:q},bits:[u,...a]});return c.f.from({name:b,vertex:{source:d.vertex,entryPoint:"main"},fragment:{source:d.fragment,entryPoint:"main"}})}],81491);let w={name:"color-bit",vertex:{header:`
            @in aColor: vec4<f32>;
        `,main:`
            vColor *= vec4<f32>(aColor.rgb * aColor.a, aColor.a);
        `}},x={name:"color-bit",vertex:{header:`
            in vec4 aColor;
        `,main:`
            vColor *= vec4(aColor.rgb * aColor.a, aColor.a);
        `}};a.s(["O",0,w,"z",0,x],68372);let y={},z={};a.s(["k",0,function(a){return z[a]||(z[a]={name:"texture-batch-bit",vertex:{header:`
                in vec2 aTextureIdAndRound;
                out float vTextureId;

            `,main:`
                vTextureId = aTextureIdAndRound.y;
            `,end:`
                if(aTextureIdAndRound.x == 1.)
                {
                    gl_Position.xy = roundPixels(gl_Position.xy, uResolution);
                }
            `},fragment:{header:`
                in float vTextureId;

                uniform sampler2D uTextures[${a}];

            `,main:`

                ${function(a){let b=[];for(let c=0;c<a;c++)c>0&&b.push("else"),c<a-1&&b.push(`if(vTextureId < ${c}.5)`),b.push("{"),b.push(`	outColor = texture(uTextures[${c}], vUV);`),b.push("}");return b.join("\n")}(a)}
            `}}),z[a]},"u",0,function(a){return y[a]||(y[a]={name:"texture-batch-bit",vertex:{header:`
                @in aTextureIdAndRound: vec2<u32>;
                @out @interpolate(flat) vTextureId : u32;
            `,main:`
                vTextureId = aTextureIdAndRound.y;
            `,end:`
                if(aTextureIdAndRound.x == 1)
                {
                    vPosition = vec4<f32>(roundPixels(vPosition.xy, globalUniforms.uResolution), vPosition.zw);
                }
            `},fragment:{header:`
                @in @interpolate(flat) vTextureId: u32;

                ${function(a){let b=[];if(1===a)b.push("@group(1) @binding(0) var textureSource1: texture_2d<f32>;"),b.push("@group(1) @binding(1) var textureSampler1: sampler;");else{let c=0;for(let d=0;d<a;d++)b.push(`@group(1) @binding(${c++}) var textureSource${d+1}: texture_2d<f32>;`),b.push(`@group(1) @binding(${c++}) var textureSampler${d+1}: sampler;`)}return b.join("\n")}(a)}
            `,main:`
                var uvDx = dpdx(vUV);
                var uvDy = dpdy(vUV);

                ${function(a){let b=[];if(1===a)b.push("outColor = textureSampleGrad(textureSource1, textureSampler1, vUV, uvDx, uvDy);");else{b.push("switch vTextureId {");for(let c=0;c<a;c++)c===a-1?b.push("  default:{"):b.push(`  case ${c}:{`),b.push(`      outColor = textureSampleGrad(textureSource${c+1}, textureSampler${c+1}, vUV, uvDx, uvDy);`),b.push("      break;}");b.push("}")}return b.join("\n")}(a)}
            `}}),y[a]}],94111);let A={name:"round-pixels-bit",vertex:{header:`
            fn roundPixels(position: vec2<f32>, targetSize: vec2<f32>) -> vec2<f32>
            {
                return (floor(((position * 0.5 + 0.5) * targetSize) + 0.5) / targetSize) * 2.0 - 1.0;
            }
        `}},B={name:"round-pixels-bit",vertex:{header:`
            vec2 roundPixels(vec2 position, vec2 targetSize)
            {
                return (floor(((position * 0.5 + 0.5) * targetSize) + 0.5) / targetSize) * 2.0 - 1.0;
            }
        `}};a.s(["Z",0,A,"a",0,B],55443)},61805,77718,a=>{let b;var c=a.i(57471),d=a.i(27402),e=a.i(56881);function f(a){let b=d.f.get().createCanvas(6,1),c=b.getContext("2d");return c.fillStyle=a,c.fillRect(0,0,6,1),b}function g(){if(void 0!==b)return b;try{let a=f("#ff00ff"),c=f("#ffff00"),e=d.f.get().createCanvas(6,1).getContext("2d");e.globalCompositeOperation="multiply",e.drawImage(a,0,0),e.drawImage(c,2,0);let g=e.getImageData(2,0,1,1);if(g){let a=g.data;b=255===a[0]&&0===a[1]&&0===a[2]}else b=!1}catch(a){b=!1}return b}a.s(["f",0,g],77718);let h={canvas:null,convertTintToImage:!1,cacheStepsPerColorChannel:8,_canUseMultiply:void 0,get canUseMultiply(){return this._canUseMultiply??(this._canUseMultiply=g())},set canUseMultiply(a){this._canUseMultiply=a},_tintMethod:null,get tintMethod(){return this._tintMethod??(this._tintMethod=this.canUseMultiply?this.tintWithMultiply:this.tintWithPerPixel)},set tintMethod(a){this._tintMethod=a},_canvasSourceCache:new WeakMap,_unpremultipliedCache:new WeakMap,getCanvasSource:a=>{let b=a.source,c=b?.resource;if(!c)return null;let e="premultiplied-alpha"===b.alphaMode,f=b.resourceWidth??b.pixelWidth,g=b.resourceHeight??b.pixelHeight,i=f!==b.pixelWidth||g!==b.pixelHeight;if(e){if((c instanceof HTMLCanvasElement||"u">typeof OffscreenCanvas&&c instanceof OffscreenCanvas)&&!i)return c;let a=h._unpremultipliedCache.get(b);if(a?.resourceId===b._resourceId)return a.canvas}if(c instanceof Uint8Array||c instanceof Uint8ClampedArray||c instanceof Int8Array||c instanceof Uint16Array||c instanceof Int16Array||c instanceof Uint32Array||c instanceof Int32Array||c instanceof Float32Array||c instanceof ArrayBuffer){let a=h._canvasSourceCache.get(b);if(a?.resourceId===b._resourceId)return a.canvas;let e=d.f.get().createCanvas(b.pixelWidth,b.pixelHeight),f=e.getContext("2d"),g=f.createImageData(b.pixelWidth,b.pixelHeight),i=g.data,j=c instanceof ArrayBuffer?new Uint8Array(c):new Uint8Array(c.buffer,c.byteOffset,c.byteLength);if("bgra8unorm"===b.format)for(let a=0;a<i.length&&a+3<j.length;a+=4)i[a]=j[a+2],i[a+1]=j[a+1],i[a+2]=j[a],i[a+3]=j[a+3];else i.set(j.subarray(0,i.length));return f.putImageData(g,0,0),h._canvasSourceCache.set(b,{canvas:e,resourceId:b._resourceId}),e}if(e){let a=d.f.get().createCanvas(b.pixelWidth,b.pixelHeight),e=a.getContext("2d",{willReadFrequently:!0});a.width=b.pixelWidth,a.height=b.pixelHeight,e.drawImage(c,0,0);let f=e.getImageData(0,0,a.width,a.height),g=f.data;for(let a=0;a<g.length;a+=4){let b=g[a+3];if(b>0){let c=255/b;g[a]=Math.min(255,g[a]*c+.5),g[a+1]=Math.min(255,g[a+1]*c+.5),g[a+2]=Math.min(255,g[a+2]*c+.5)}}return e.putImageData(f,0,0),h._unpremultipliedCache.set(b,{canvas:a,resourceId:b._resourceId}),a}if(i){let a=h._canvasSourceCache.get(b);if(a?.resourceId===b._resourceId)return a.canvas;let e=d.f.get().createCanvas(b.pixelWidth,b.pixelHeight),f=e.getContext("2d");return e.width=b.pixelWidth,e.height=b.pixelHeight,f.drawImage(c,0,0),h._canvasSourceCache.set(b,{canvas:e,resourceId:b._resourceId}),e}return c},getTintedCanvas:(a,b)=>{let e=a.texture,f=c.f.shared.setValue(b).toHex(),g=e.tintCache||(e.tintCache={}),i=g[f],j=e.source._resourceId;if(i?.tintId===j)return i;let k=i&&"getContext"in i?i:d.f.get().createCanvas();if(h.tintMethod(e,b,k),k.tintId=j,h.convertTintToImage&&void 0!==k.toDataURL){let a=d.f.get().createImage();a.src=k.toDataURL(),a.tintId=j,g[f]=a}else g[f]=k;return g[f]},getTintedPattern:(a,b)=>{let e=c.f.shared.setValue(b).toHex(),f=a.patternCache||(a.patternCache={}),g=a.source._resourceId,i=f[e];return i?.tintId===g||(h.canvas||(h.canvas=d.f.get().createCanvas()),h.tintMethod(a,b,h.canvas),(i=h.canvas.getContext("2d").createPattern(h.canvas,"repeat")).tintId=g,f[e]=i),i},applyPatternTransform:(a,b,c=!0)=>{if(!b||!a.setTransform)return;let d=globalThis.DOMMatrix;if(!d)return;let e=new d([b.a,b.b,b.c,b.d,b.tx,b.ty]);a.setTransform(c?e.inverse():e)},tintWithMultiply:(a,b,d)=>{let f=d.getContext("2d"),g=a.frame.clone(),i=a.source._resolution??a.source.resolution??1,j=a.rotate;g.x*=i,g.y*=i,g.width*=i,g.height*=i;let k=e.f.isVertical(j),l=k?g.height:g.width,m=k?g.width:g.height;d.width=Math.ceil(l),d.height=Math.ceil(m),f.save(),0xffffff!==b&&(f.fillStyle=c.f.shared.setValue(b).toHex(),f.fillRect(0,0,l,m),f.globalCompositeOperation="multiply");let n=h.getCanvasSource(a);n&&(j&&h._applyInverseRotation(f,j,g.width,g.height),f.drawImage(n,g.x,g.y,g.width,g.height,0,0,g.width,g.height),0xffffff!==b&&(f.globalCompositeOperation="destination-atop",f.drawImage(n,g.x,g.y,g.width,g.height,0,0,g.width,g.height))),f.restore()},tintWithOverlay:(a,b,d)=>{let f=d.getContext("2d"),g=a.frame.clone(),i=a.source._resolution??a.source.resolution??1,j=a.rotate;g.x*=i,g.y*=i,g.width*=i,g.height*=i;let k=e.f.isVertical(j),l=k?g.height:g.width,m=k?g.width:g.height;d.width=Math.ceil(l),d.height=Math.ceil(m),f.save(),f.globalCompositeOperation="copy",f.fillStyle=c.f.shared.setValue(b).toHex(),f.fillRect(0,0,l,m),f.globalCompositeOperation="destination-atop";let n=h.getCanvasSource(a);n&&(j&&h._applyInverseRotation(f,j,g.width,g.height),f.drawImage(n,g.x,g.y,g.width,g.height,0,0,g.width,g.height)),f.restore()},tintWithPerPixel:(a,b,c)=>{let d=c.getContext("2d"),f=a.frame.clone(),g=a.source._resolution??a.source.resolution??1,i=a.rotate;f.x*=g,f.y*=g,f.width*=g,f.height*=g;let j=e.f.isVertical(i),k=j?f.height:f.width,l=j?f.width:f.height;c.width=Math.ceil(k),c.height=Math.ceil(l),d.save(),d.globalCompositeOperation="copy";let m=h.getCanvasSource(a);if(!m)return void d.restore();i&&h._applyInverseRotation(d,i,f.width,f.height),d.drawImage(m,f.x,f.y,f.width,f.height,0,0,f.width,f.height),d.restore();let n=b>>16&255,o=b>>8&255,p=255&b,q=d.getImageData(0,0,k,l),r=q.data;for(let a=0;a<r.length;a+=4)r[a]=r[a]*n/255,r[a+1]=r[a+1]*o/255,r[a+2]=r[a+2]*p/255;d.putImageData(q,0,0)},_applyInverseRotation:(a,b,c,d)=>{let f=e.f.inv(b),g=e.f.uX(f),h=e.f.uY(f),i=e.f.vX(f),j=e.f.vY(f),k=-Math.min(0,g*c,i*d,g*c+i*d),l=-Math.min(0,h*c,j*d,h*c+j*d);a.transform(g,h,i,j,k,l)}};a.s(["f",0,h],61805)},77953,a=>{var b=a.i(32543);let c={};a.s(["f",0,function(a){let d=c[a];if(d)return d;let e=new Int32Array(a);for(let b=0;b<a;b++)e[b]=b;return c[a]=new b.f({uTextures:{value:e,type:"i32",size:a}},{isStatic:!0})}])},89506,a=>{a.s(["f",0,function(a,b,c){let d=(a>>24&255)/255;b[c++]=(255&a)/255*d,b[c++]=(a>>8&255)/255*d,b[c++]=(a>>16&255)/255*d,b[c++]=d}])},37846,a=>{a.s(["f",0,class{constructor(){this.batcherName="default",this.topology="triangle-list",this.attributeSize=4,this.indexSize=6,this.packAsQuad=!0,this.roundPixels=0,this._attributeStart=0,this._batcher=null,this._batch=null}get blendMode(){return this.renderable.groupBlendMode}get color(){return this.renderable.groupColorAlpha}reset(){this.renderable=null,this.texture=null,this._batcher=null,this._batch=null,this.bounds=null}destroy(){this.reset()}}])},33219,a=>{a.s(["f",0,class{constructor(a){this.items=Object.create(null);let{renderer:b,type:c,onUnload:d,priority:e,name:f}=a;this._renderer=b,b.gc.addResourceHash(this,"items",c,e??0),this._onUnload=d,this.name=f}add(a){return!this.items[a.uid]&&(this.items[a.uid]=a,a.once("unload",this.remove,this),a._gcLastUsed=this._renderer.gc.now,!0)}remove(a,...b){if(!this.items[a.uid])return;let c=a._gpuData[this._renderer.uid];c&&(this._onUnload?.(a,...b),a.off("unload",this.remove,this),c.destroy(),a._gpuData[this._renderer.uid]=null,this.items[a.uid]=null)}removeAll(...a){Object.values(this.items).forEach(b=>b&&this.remove(b,...a))}destroy(...a){this.removeAll(...a),this.items=Object.create(null),this._renderer=null,this._onUnload=null}}])}]);})()