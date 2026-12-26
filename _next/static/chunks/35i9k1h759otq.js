(()=>{"use strict";(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,54126,a=>{var b=a.i(81107),c=a.i(27076),d=a.i(65654),e=a.i(22558);let f=class a extends d.f{constructor(b){super(b={...a.defaultOptions,...b}),this.enabled=!0,this._state=e.A.for2d(),this.blendMode=b.blendMode,this.padding=b.padding,"boolean"==typeof b.antialias?this.antialias=b.antialias?"on":"off":this.antialias=b.antialias,this.resolution=b.resolution,this.blendRequired=b.blendRequired,this.clipToViewport=b.clipToViewport,this.addResource("uTexture",0,1),b.blendRequired&&this.addResource("uBackTexture",0,3)}apply(a,b,c,d){a.applyFilter(this,b,c,d)}get blendMode(){return this._state.blendMode}set blendMode(a){this._state.blendMode=a}static from(d){let e,f,{gpu:g,gl:h,...i}=d;return g&&(e=c.f.from(g)),h&&(f=b.f.from(h)),new a({gpuProgram:e,glProgram:f,...i})}};f.defaultOptions={blendMode:"normal",resolution:1,padding:0,antialias:"off",blendRequired:!1,clipToViewport:!0},a.s(["f",0,f])},68750,a=>{var b=a.i(94359),c=a.i(31320);let d={};a.s(["f",0,function(a,e,f){let g=0x811c9dc5;for(let b=0;b<e;b++)g^=a[b].uid,g=Math.imul(g,0x1000193)>>>0;return d[g]||function(a,e,f,g){let h={},i=0;for(let b=0;b<g;b++){let d=b<e?a[b]:c.f.EMPTY.source;h[i++]=d.source,h[i++]=d.style}let j=new b.f(h);return d[f]=j,j}(a,e,g,f)}])},87323,18102,96108,28028,45284,a=>{var b,c=a.i(24314);class d{constructor(a){"number"==typeof a?this.rawBinaryData=new ArrayBuffer(a):a instanceof Uint8Array?this.rawBinaryData=a.buffer:this.rawBinaryData=a,this.uint32View=new Uint32Array(this.rawBinaryData),this.float32View=new Float32Array(this.rawBinaryData),this.size=this.rawBinaryData.byteLength}get int8View(){return this._int8View||(this._int8View=new Int8Array(this.rawBinaryData)),this._int8View}get uint8View(){return this._uint8View||(this._uint8View=new Uint8Array(this.rawBinaryData)),this._uint8View}get int16View(){return this._int16View||(this._int16View=new Int16Array(this.rawBinaryData)),this._int16View}get int32View(){return this._int32View||(this._int32View=new Int32Array(this.rawBinaryData)),this._int32View}get float64View(){return this._float64Array||(this._float64Array=new Float64Array(this.rawBinaryData)),this._float64Array}get bigUint64View(){return this._bigUint64Array||(this._bigUint64Array=new BigUint64Array(this.rawBinaryData)),this._bigUint64Array}view(a){return this[`${a}View`]}destroy(){this.rawBinaryData=null,this.uint32View=null,this.float32View=null,this.uint16View=null,this._int8View=null,this._uint8View=null,this._int16View=null,this._int32View=null,this._float64Array=null,this._bigUint64Array=null}static sizeOf(a){switch(a){case"int8":case"uint8":return 1;case"int16":case"uint16":return 2;case"int32":case"uint32":case"float32":return 4;default:throw Error(`${a} isn't a valid view type`)}}}var e=a.i(49864),f=a.i(48446);function g(a,b,c,d){if(c??(c=0),d??(d=Math.min(a.byteLength-c,b.byteLength)),7&c||7&d)if(3&c||3&d)new Uint8Array(b).set(new Uint8Array(a,c,d));else{let e=d/4;new Float32Array(b,0,e).set(new Float32Array(a,c,e))}else{let e=d/8;new Float64Array(b,0,e).set(new Float64Array(a,c,e))}}a.s(["f",0,g],18102);let h={normal:"normal-npm",add:"add-npm",screen:"screen-npm"};var i=((b=i||{})[b.DISABLED=0]="DISABLED",b[b.RENDERING_MASK_ADD=1]="RENDERING_MASK_ADD",b[b.MASK_ACTIVE=2]="MASK_ACTIVE",b[b.INVERSE_MASK_ACTIVE=3]="INVERSE_MASK_ACTIVE",b[b.RENDERING_MASK_REMOVE=4]="RENDERING_MASK_REMOVE",b[b.NONE=5]="NONE",b);function j(a,b){return"no-premultiply-alpha"===b.alphaMode&&h[a]||a}a.s(["U",0,i,"q",0,h],96108);var k=a.i(29281);function l(a,b){if(0===a)throw Error("Invalid value of `0` passed to `checkMaxIfStatementsInShader`");let c=b.createShader(b.FRAGMENT_SHADER);try{for(;;){let d="precision mediump float;\nvoid main(void){\nfloat test = 0.1;\n%forloop%\ngl_FragColor = vec4(0.0);\n}".replace(/%forloop%/gi,function(a){let b="";for(let c=0;c<a;++c)c>0&&(b+="\nelse "),c<a-1&&(b+=`if(test == ${c}.0){}`);return b}(a));if(b.shaderSource(c,d),b.compileShader(c),b.getShaderParameter(c,b.COMPILE_STATUS))break;a=a/2|0}}finally{b.deleteShader(c)}return a}a.s(["f",0,l],28028);let m=null;class n{constructor(){this.ids=Object.create(null),this.textures=[],this.count=0}clear(){for(let a=0;a<this.count;a++){let b=this.textures[a];this.textures[a]=null,this.ids[b.uid]=null}this.count=0}}class o{constructor(){this.renderPipeId="batch",this.action="startBatch",this.start=0,this.size=0,this.textures=new n,this.blendMode="normal",this.topology="triangle-strip",this.canBundle=!0}destroy(){this.textures=null,this.gpuBindGroup=null,this.bindGroup=null,this.batcher=null,this.elements=null}}let p=[],q=0;function r(){return q>0?p[--q]:new o}function s(a){a.elements=null,p[q++]=a}f.f.register({clear:()=>{if(p.length>0)for(let a of p)a&&a.destroy();p.length=0,q=0}});let t=0,u=class a{constructor(b){this.uid=(0,c.f)("batcher"),this.dirty=!0,this.batchIndex=0,this.batches=[],this._elements=[],(b={...a.defaultOptions,...b}).maxTextures||((0,e.K)("v8.8.0","maxTextures is a required option for Batcher now, please pass it in the options"),b.maxTextures=function(){if(m)return m;let a=(0,k.f)();return m=l(m=a.getParameter(a.MAX_TEXTURE_IMAGE_UNITS),a),a.getExtension("WEBGL_lose_context")?.loseContext(),m}());let{maxTextures:f,attributesInitialSize:g,indicesInitialSize:h}=b;this.attributeBuffer=new d(4*g),this.indexBuffer=new Uint16Array(h),this.maxTextures=f}begin(){this.elementSize=0,this.elementStart=0,this.indexSize=0,this.attributeSize=0;for(let a=0;a<this.batchIndex;a++)s(this.batches[a]);this.batchIndex=0,this._batchIndexStart=0,this._batchIndexSize=0,this.dirty=!0}add(a){this._elements[this.elementSize++]=a,a._indexStart=this.indexSize,a._attributeStart=this.attributeSize,a._batcher=this,this.indexSize+=a.indexSize,this.attributeSize+=a.attributeSize*this.vertexSize}checkAndUpdateTexture(a,b){let c=a._batch.textures.ids[b._source.uid];return(!!c||0===c)&&(a._textureId=c,a.texture=b,!0)}updateElement(a){this.dirty=!0;let b=this.attributeBuffer;a.packAsQuad?this.packQuadAttributes(a,b.float32View,b.uint32View,a._attributeStart,a._textureId):this.packAttributes(a,b.float32View,b.uint32View,a._attributeStart,a._textureId)}break(a){let b=this._elements;if(!b[this.elementStart])return;let c=r(),d=c.textures;d.clear();let e=b[this.elementStart],f=j(e.blendMode,e.texture._source),g=e.topology;4*this.attributeSize>this.attributeBuffer.size&&this._resizeAttributeBuffer(4*this.attributeSize),this.indexSize>this.indexBuffer.length&&this._resizeIndexBuffer(this.indexSize);let h=this.attributeBuffer.float32View,i=this.attributeBuffer.uint32View,k=this.indexBuffer,l=this._batchIndexSize,m=this._batchIndexStart,n="startBatch",o=[],p=this.maxTextures;for(let e=this.elementStart;e<this.elementSize;++e){let q=b[e];b[e]=null;let s=q.texture._source,u=j(q.blendMode,s),v=f!==u||g!==q.topology;if(s._batchTick===t&&!v){q._textureId=s._textureBindLocation,l+=q.indexSize,q.packAsQuad?(this.packQuadAttributes(q,h,i,q._attributeStart,q._textureId),this.packQuadIndex(k,q._indexStart,q._attributeStart/this.vertexSize)):(this.packAttributes(q,h,i,q._attributeStart,q._textureId),this.packIndex(q,k,q._indexStart,q._attributeStart/this.vertexSize)),q._batch=c,o.push(q);continue}(d.count>=p||v)&&(this._finishBatch(c,m,l-m,d,f,g,a,n,o),n="renderBatch",m=l,f=u,g=q.topology,(d=(c=r()).textures).clear(),o=[],++t),s._batchTick=t,q._textureId=s._textureBindLocation=d.count,d.ids[s.uid]=d.count,d.textures[d.count++]=s,q._batch=c,o.push(q),l+=q.indexSize,q.packAsQuad?(this.packQuadAttributes(q,h,i,q._attributeStart,q._textureId),this.packQuadIndex(k,q._indexStart,q._attributeStart/this.vertexSize)):(this.packAttributes(q,h,i,q._attributeStart,q._textureId),this.packIndex(q,k,q._indexStart,q._attributeStart/this.vertexSize))}d.count>0&&(this._finishBatch(c,m,l-m,d,f,g,a,n,o),m=l,++t),this.elementStart=this.elementSize,this._batchIndexStart=m,this._batchIndexSize=l}_finishBatch(a,b,c,d,e,f,g,h,i){a.gpuBindGroup=null,a.bindGroup=null,a.action=h,a.batcher=this,a.textures=d,a.blendMode=e,a.topology=f,a.start=b,a.size=c,a.elements=i,++t,this.batches[this.batchIndex++]=a,g.add(a)}finish(a){this.break(a)}ensureAttributeBuffer(a){4*a<=this.attributeBuffer.size||this._resizeAttributeBuffer(4*a)}ensureIndexBuffer(a){a<=this.indexBuffer.length||this._resizeIndexBuffer(a)}_resizeAttributeBuffer(a){let b=new d(Math.max(a,2*this.attributeBuffer.size));g(this.attributeBuffer.rawBinaryData,b.rawBinaryData),this.attributeBuffer=b}_resizeIndexBuffer(a){let b=this.indexBuffer,c=Math.max(a,1.5*b.length),d=(c+=c%2)>65535?new Uint32Array(c):new Uint16Array(c);if(d.BYTES_PER_ELEMENT!==b.BYTES_PER_ELEMENT)for(let a=0;a<b.length;a++)d[a]=b[a];else g(b.buffer,d.buffer);this.indexBuffer=d}packQuadIndex(a,b,c){a[b]=c+0,a[b+1]=c+1,a[b+2]=c+2,a[b+3]=c+0,a[b+4]=c+2,a[b+5]=c+3}packIndex(a,b,c,d){let e=a.indices,f=a.indexSize,g=a.indexOffset,h=a.attributeOffset;for(let a=0;a<f;a++)b[c++]=d+e[a+g]-h}destroy(a={}){if(null!==this.batches){for(let a=0;a<this.batchIndex;a++)s(this.batches[a]);this.batches=null,this.geometry.destroy(!0),this.geometry=null,a.shader&&(this.shader?.destroy(),this.shader=null);for(let a=0;a<this._elements.length;a++)this._elements[a]&&(this._elements[a]._batch=null);this._elements=null,this.indexBuffer=null,this.attributeBuffer.destroy(),this.attributeBuffer=null}}};u.defaultOptions={maxTextures:null,attributesInitialSize:4,indicesInitialSize:6},a.s(["f",0,u],87323);var v=a.i(85465),w=a.i(64957),x=a.i(60406);let y=new Float32Array(1),z=new Uint32Array(1);class A extends x.f{constructor(){let a=new v.f({data:y,label:"attribute-batch-buffer",usage:w.f.VERTEX|w.f.COPY_DST,shrinkToFit:!1});super({attributes:{aPosition:{buffer:a,format:"float32x2",stride:24,offset:0},aUV:{buffer:a,format:"float32x2",stride:24,offset:8},aColor:{buffer:a,format:"unorm8x4",stride:24,offset:16},aTextureIdAndRound:{buffer:a,format:"uint16x2",stride:24,offset:20}},indexBuffer:new v.f({data:z,label:"index-batch-buffer",usage:w.f.INDEX|w.f.COPY_DST,shrinkToFit:!1})})}}a.s(["f",0,A],45284)},97828,a=>{var b=a.i(47760),c=a.i(87323),d=a.i(45284),e=a.i(81491),f=a.i(68372),g=a.i(94111),h=a.i(55443),i=a.i(77953),j=a.i(65654);class k extends j.f{constructor(a){super({glProgram:(0,e.L)({name:"batch",bits:[f.z,(0,g.k)(a),h.a]}),gpuProgram:(0,e.M)({name:"batch",bits:[f.O,(0,g.u)(a),h.Z]}),resources:{batchSamplers:(0,i.f)(a)}}),this.maxTextures=a}}let l=null,m=class a extends c.f{constructor(b){super(b),this.geometry=new d.f,this.name=a.extension.name,this.vertexSize=6,l??(l=new k(b.maxTextures)),this.shader=l}packAttributes(a,b,c,d,e){let f=e<<16|65535&a.roundPixels,g=a.transform,h=g.a,i=g.b,j=g.c,k=g.d,l=g.tx,m=g.ty,{positions:n,uvs:o}=a,p=a.color,q=a.attributeOffset,r=q+a.attributeSize;for(let a=q;a<r;a++){let e=2*a,g=n[e],q=n[e+1];b[d++]=h*g+j*q+l,b[d++]=k*q+i*g+m,b[d++]=o[e],b[d++]=o[e+1],c[d++]=p,c[d++]=f}}packQuadAttributes(a,b,c,d,e){let f=a.texture,g=a.transform,h=g.a,i=g.b,j=g.c,k=g.d,l=g.tx,m=g.ty,n=a.bounds,o=n.maxX,p=n.minX,q=n.maxY,r=n.minY,s=f.uvs,t=a.color,u=e<<16|65535&a.roundPixels;b[d+0]=h*p+j*r+l,b[d+1]=k*r+i*p+m,b[d+2]=s.x0,b[d+3]=s.y0,c[d+4]=t,c[d+5]=u,b[d+6]=h*o+j*r+l,b[d+7]=k*r+i*o+m,b[d+8]=s.x1,b[d+9]=s.y1,c[d+10]=t,c[d+11]=u,b[d+12]=h*o+j*q+l,b[d+13]=k*q+i*o+m,b[d+14]=s.x2,b[d+15]=s.y2,c[d+16]=t,c[d+17]=u,b[d+18]=h*p+j*q+l,b[d+19]=k*q+i*p+m,b[d+20]=s.x3,b[d+21]=s.y3,c[d+22]=t,c[d+23]=u}_updateMaxTextures(a){this.shader.maxTextures!==a&&(l=new k(a),this.shader=l)}destroy(){this.shader=null,super.destroy()}};m.extension={type:[b.x.Batcher],name:"default"},a.s(["f",0,m],97828)},81491,68372,94111,55443,a=>{var b=a.i(81107),c=a.i(27076),d=a.i(85830);function e(a,b,c){if(a)for(let e in a){let f=b[e.toLocaleLowerCase()];if(f){let b=a[e];"header"===e&&(b=b.replace(/@in\s+[^;]+;\s*/g,"").replace(/@out\s+[^;]+;\s*/g,"")),c&&f.push(`//----${c}----//`),f.push(b)}else(0,d.f)(`${e} placement hook does not exist in shader`)}}let f=/\{\{(.*?)\}\}/g;function g(a){let b={};return(a.match(f)?.map(a=>a.replace(/[{()}]/g,""))??[]).forEach(a=>{b[a]=[]}),b}function h(a,b){let c,d=/@in\s+([^;]+);/g;for(;null!==(c=d.exec(a));)b.push(c[1])}function i(a,b,c=!1){let d=[];h(b,d),a.forEach(a=>{a.header&&h(a.header,d)}),c&&d.sort();let e=d.map((a,b)=>`       @location(${b}) ${a},`).join("\n"),f=b.replace(/@in\s+[^;]+;\s*/g,"");return f.replace("{{in}}",`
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
        `}};a.s(["Z",0,A,"a",0,B],55443)},35066,90532,a=>{let b={name:"local-uniform-bit",vertex:{header:`

            struct LocalUniforms {
                uTransformMatrix:mat3x3<f32>,
                uColor:vec4<f32>,
                uRound:f32,
            }

            @group(1) @binding(0) var<uniform> localUniforms : LocalUniforms;
        `,main:`
            vColor *= localUniforms.uColor;
            modelMatrix *= localUniforms.uTransformMatrix;
        `,end:`
            if(localUniforms.uRound == 1)
            {
                vPosition = vec4(roundPixels(vPosition.xy, globalUniforms.uResolution), vPosition.zw);
            }
        `}},c={...b,vertex:{...b.vertex,header:b.vertex.header.replace("group(1)","group(2)")}},d={name:"local-uniform-bit",vertex:{header:`

            uniform mat3 uTransformMatrix;
            uniform vec4 uColor;
            uniform float uRound;
        `,main:`
            vColor *= uColor;
            modelMatrix = uTransformMatrix;
        `,end:`
            if(uRound == 1.)
            {
                gl_Position.xy = roundPixels(gl_Position.xy, uResolution);
            }
        `}};a.s(["M",0,c,"Y",0,d,"q",0,b],35066);let e={name:"texture-bit",vertex:{header:`

        struct TextureUniforms {
            uTextureMatrix:mat3x3<f32>,
        }

        @group(2) @binding(2) var<uniform> textureUniforms : TextureUniforms;
        `,main:`
            uv = (textureUniforms.uTextureMatrix * vec3(uv, 1.0)).xy;
        `},fragment:{header:`
            @group(2) @binding(0) var uTexture: texture_2d<f32>;
            @group(2) @binding(1) var uSampler: sampler;


        `,main:`
            outColor = textureSample(uTexture, uSampler, vUV);
        `}},f={name:"texture-bit",vertex:{header:`
            uniform mat3 uTextureMatrix;
        `,main:`
            uv = (uTextureMatrix * vec3(uv, 1.0)).xy;
        `},fragment:{header:`
        uniform sampler2D uTexture;


        `,main:`
            outColor = texture(uTexture, vUV);
        `}};a.s(["S",0,e,"X",0,f],90532)},77953,a=>{var b=a.i(32543);let c={};a.s(["f",0,function(a){let d=c[a];if(d)return d;let e=new Int32Array(a);for(let b=0;b<a;b++)e[b]=b;return c[a]=new b.f({uTextures:{value:e,type:"i32",size:a}},{isStatic:!0})}])},35656,39391,a=>{var b=a.i(85830),c=a.i(46820);a.s(["f",0,function(a,d){for(let c in a.attributes){let e=a.attributes[c],f=d[c];f?(e.format??(e.format=f.format),e.offset??(e.offset=f.offset),e.instance??(e.instance=f.instance)):e.format||(0,b.f)(`Attribute ${c} is not present in the shader, but is present in the geometry. Unable to infer attribute details.`)}!function(a){let{buffers:b,attributes:d}=a,e={},f={};for(let a in b){let c=b[a];e[c.uid]=0,f[c.uid]=0}for(let a in d){let b=d[a];e[b.buffer.uid]+=(0,c.f)(b.format).stride}for(let a in d){let b=d[a];b.stride??(b.stride=e[b.buffer.uid]),b.start??(b.start=f[b.buffer.uid]),f[b.buffer.uid]+=(0,c.f)(b.format).stride}}(a)}],35656);var d=a.i(96108);let e=[];e[d.U.NONE]=void 0,e[d.U.DISABLED]={stencilWriteMask:0,stencilReadMask:0},e[d.U.RENDERING_MASK_ADD]={stencilFront:{compare:"equal",passOp:"increment-clamp"},stencilBack:{compare:"equal",passOp:"increment-clamp"}},e[d.U.RENDERING_MASK_REMOVE]={stencilFront:{compare:"equal",passOp:"decrement-clamp"},stencilBack:{compare:"equal",passOp:"decrement-clamp"}},e[d.U.MASK_ACTIVE]={stencilWriteMask:0,stencilFront:{compare:"equal",passOp:"keep"},stencilBack:{compare:"equal",passOp:"keep"}},e[d.U.INVERSE_MASK_ACTIVE]={stencilWriteMask:0,stencilFront:{compare:"not-equal",passOp:"keep"},stencilBack:{compare:"not-equal",passOp:"keep"}},a.s(["f",0,e],39391)},28353,92715,62039,33156,87784,a=>{var b=a.i(55364),c=a.i(85465),d=a.i(64957);a.s(["f",0,class{constructor(a){this._syncFunctionHash=Object.create(null),this._adaptor=a,this._systemCheck()}_systemCheck(){if(!(0,b.f)())throw Error("Current environment does not allow unsafe-eval, please use pixi.js/unsafe-eval module to enable support.")}ensureUniformGroup(a){let b=this.getUniformGroupData(a);a.buffer||(a.buffer=new c.f({data:new Float32Array(b.layout.size/4),usage:d.f.UNIFORM|d.f.COPY_DST}))}getUniformGroupData(a){return this._syncFunctionHash[a._signature]||this._initUniformGroup(a)}_initUniformGroup(a){let b=a._signature,c=this._syncFunctionHash[b];if(!c){let d=Object.keys(a.uniformStructures).map(b=>a.uniformStructures[b]),e=this._adaptor.createUboElements(d),f=this._generateUboSync(e.uboElements);c=this._syncFunctionHash[b]={layout:e,syncFunction:f}}return this._syncFunctionHash[b]}_generateUboSync(a){return this._adaptor.generateUboSync(a)}syncUniformGroup(a,b,e){let f=this.getUniformGroupData(a);a.buffer||(a.buffer=new c.f({data:new Float32Array(f.layout.size/4),usage:d.f.UNIFORM|d.f.COPY_DST}));let g=null;return b||(b=a.buffer.data,g=a.buffer.dataInt32),e||(e=0),f.syncFunction(a.uniforms,b,g,e),!0}updateUniformGroup(a){if(a.isStatic&&!a._dirtyId)return!1;a._dirtyId=0;let b=this.syncUniformGroup(a);return a.buffer.update(),b}destroy(){this._syncFunctionHash=null}}],28353);let e=[{type:"mat3x3<f32>",test:a=>void 0!==a.value.a,ubo:`
            var matrix = uv[name].toArray(true);
            data[offset] = matrix[0];
            data[offset + 1] = matrix[1];
            data[offset + 2] = matrix[2];
            data[offset + 4] = matrix[3];
            data[offset + 5] = matrix[4];
            data[offset + 6] = matrix[5];
            data[offset + 8] = matrix[6];
            data[offset + 9] = matrix[7];
            data[offset + 10] = matrix[8];
        `,uniform:`
            gl.uniformMatrix3fv(ud[name].location, false, uv[name].toArray(true));
        `},{type:"vec4<f32>",test:a=>"vec4<f32>"===a.type&&1===a.size&&void 0!==a.value.width,ubo:`
            v = uv[name];
            data[offset] = v.x;
            data[offset + 1] = v.y;
            data[offset + 2] = v.width;
            data[offset + 3] = v.height;
        `,uniform:`
            cv = ud[name].value;
            v = uv[name];
            if (cv[0] !== v.x || cv[1] !== v.y || cv[2] !== v.width || cv[3] !== v.height) {
                cv[0] = v.x;
                cv[1] = v.y;
                cv[2] = v.width;
                cv[3] = v.height;
                gl.uniform4f(ud[name].location, v.x, v.y, v.width, v.height);
            }
        `},{type:"vec2<f32>",test:a=>"vec2<f32>"===a.type&&1===a.size&&void 0!==a.value.x,ubo:`
            v = uv[name];
            data[offset] = v.x;
            data[offset + 1] = v.y;
        `,uniform:`
            cv = ud[name].value;
            v = uv[name];
            if (cv[0] !== v.x || cv[1] !== v.y) {
                cv[0] = v.x;
                cv[1] = v.y;
                gl.uniform2f(ud[name].location, v.x, v.y);
            }
        `},{type:"vec4<f32>",test:a=>"vec4<f32>"===a.type&&1===a.size&&void 0!==a.value.red,ubo:`
            v = uv[name];
            data[offset] = v.red;
            data[offset + 1] = v.green;
            data[offset + 2] = v.blue;
            data[offset + 3] = v.alpha;
        `,uniform:`
            cv = ud[name].value;
            v = uv[name];
            if (cv[0] !== v.red || cv[1] !== v.green || cv[2] !== v.blue || cv[3] !== v.alpha) {
                cv[0] = v.red;
                cv[1] = v.green;
                cv[2] = v.blue;
                cv[3] = v.alpha;
                gl.uniform4f(ud[name].location, v.red, v.green, v.blue, v.alpha);
            }
        `},{type:"vec3<f32>",test:a=>"vec3<f32>"===a.type&&1===a.size&&void 0!==a.value.red,ubo:`
            v = uv[name];
            data[offset] = v.red;
            data[offset + 1] = v.green;
            data[offset + 2] = v.blue;
        `,uniform:`
            cv = ud[name].value;
            v = uv[name];
            if (cv[0] !== v.red || cv[1] !== v.green || cv[2] !== v.blue) {
                cv[0] = v.red;
                cv[1] = v.green;
                cv[2] = v.blue;
                gl.uniform3f(ud[name].location, v.red, v.green, v.blue);
            }
        `}];function f(a,b){return`
        for (let i = 0; i < ${a*b}; i++) {
            data[offset + (((i / ${a})|0) * 4) + (i % ${a})] = v[i];
        }
    `}a.s(["f",0,e],92715),a.s(["f",0,function(a,b,c){let d=[`
        var v = null;
        var v2 = null;
        var t = 0;
        var index = 0;
        var name = null;
        var arrayOffset = null;
    `],f=0;for(let g=0;g<a.length;g++){let h=a[g],i=h.data.name,j=!1,k=0;for(let a=0;a<e.length;a++)if(e[a].test(h.data)){k=h.offset/4,d.push(`name = "${i}";`,`offset += ${k-f};`,e[a].ubo),j=!0;break}if(!j)if(h.data.size>1)k=h.offset/4,d.push(c(h,k-f));else{let a=b[h.data.type];k=h.offset/4,d.push(`
                    v = uv.${i};
                    offset += ${k-f};
                    ${a};
                `)}f=k}return Function("uv","data","dataInt32","offset",d.join("\n"))}],62039);let g={f32:`
        data[offset] = v;`,i32:`
        dataInt32[offset] = v;`,u32:`
        dataInt32[offset] = v;`,"vec2<f32>":`
        data[offset] = v[0];
        data[offset + 1] = v[1];`,"vec3<f32>":`
        data[offset] = v[0];
        data[offset + 1] = v[1];
        data[offset + 2] = v[2];`,"vec4<f32>":`
        data[offset] = v[0];
        data[offset + 1] = v[1];
        data[offset + 2] = v[2];
        data[offset + 3] = v[3];`,"vec2<i32>":`
        dataInt32[offset] = v[0];
        dataInt32[offset + 1] = v[1];`,"vec3<i32>":`
        dataInt32[offset] = v[0];
        dataInt32[offset + 1] = v[1];
        dataInt32[offset + 2] = v[2];`,"vec4<i32>":`
        dataInt32[offset] = v[0];
        dataInt32[offset + 1] = v[1];
        dataInt32[offset + 2] = v[2];
        dataInt32[offset + 3] = v[3];`,"vec2<u32>":`
        dataInt32[offset] = v[0];
        dataInt32[offset + 1] = v[1];`,"vec3<u32>":`
        dataInt32[offset] = v[0];
        dataInt32[offset + 1] = v[1];
        dataInt32[offset + 2] = v[2];`,"vec4<u32>":`
        dataInt32[offset] = v[0];
        dataInt32[offset + 1] = v[1];
        dataInt32[offset + 2] = v[2];
        dataInt32[offset + 3] = v[3];`,"mat2x2<f32>":`
        data[offset] = v[0];
        data[offset + 1] = v[1];
        data[offset + 4] = v[2];
        data[offset + 5] = v[3];`,"mat3x3<f32>":`
        data[offset] = v[0];
        data[offset + 1] = v[1];
        data[offset + 2] = v[2];
        data[offset + 4] = v[3];
        data[offset + 5] = v[4];
        data[offset + 6] = v[5];
        data[offset + 8] = v[6];
        data[offset + 9] = v[7];
        data[offset + 10] = v[8];`,"mat4x4<f32>":`
        for (let i = 0; i < 16; i++) {
            data[offset + i] = v[i];
        }`,"mat3x2<f32>":f(3,2),"mat4x2<f32>":f(4,2),"mat2x3<f32>":f(2,3),"mat4x3<f32>":f(4,3),"mat2x4<f32>":f(2,4),"mat3x4<f32>":f(3,4)},h={...g,"mat2x2<f32>":`
        data[offset] = v[0];
        data[offset + 1] = v[1];
        data[offset + 2] = v[2];
        data[offset + 3] = v[3];
    `};a.s(["E",0,g,"c",0,h],33156);var i=a.i(95932),j=a.i(24314);class k extends i.f{constructor({buffer:a,offset:b,size:c,watch:d=!0}){super(),this.uid=(0,j.f)("buffer"),this._resourceType="bufferResource",this._resourceId=(0,j.f)("resource"),this._bufferResource=!0,this.destroyed=!1,this.buffer=a,this.offset=0|b,this.size=c,this.watch=d,d&&this.buffer.on("change",this.onBufferChange,this)}get _gcLastUsed(){return this.buffer?._gcLastUsed??-1}set _gcLastUsed(a){this.buffer&&(this.buffer._gcLastUsed=a)}onBufferChange(){this._resourceId=(0,j.f)("resource"),this.emit("change",this)}destroy(a=!1){this.destroyed=!0,a&&this.buffer.destroy(),this.emit("change",this),this.watch&&this.buffer.off("change",this.onBufferChange,this),this.buffer=null,this.removeAllListeners()}}a.s(["f",0,k],87784)},87567,a=>{a.s(["f",0,function(a,b,c,d,e){if((a=Math.max(0,a))>=(b=Math.min(b,c*d)))return 0;let f=Math.floor(a/c),g=a-f*c,h=Math.floor(b/c),i=b-h*c;if(f===h)return e[0].set(g,f,i-g,1),1;let j=0,k=f;return g>0&&(e[j++].set(g,f,c-g,1),k++),h>k&&e[j++].set(0,k,c,h-k),i>0&&e[j++].set(0,h,i,1),j}])},89506,a=>{a.s(["f",0,function(a,b,c){let d=(a>>24&255)/255;b[c++]=(255&a)/255*d,b[c++]=(a>>8&255)/255*d,b[c++]=(a>>16&255)/255*d,b[c++]=d}])},37846,a=>{a.s(["f",0,class{constructor(){this.batcherName="default",this.topology="triangle-list",this.attributeSize=4,this.indexSize=6,this.packAsQuad=!0,this.roundPixels=0,this._attributeStart=0,this._batcher=null,this._batch=null}get blendMode(){return this.renderable.groupBlendMode}get color(){return this.renderable.groupColorAlpha}reset(){this.renderable=null,this.texture=null,this._batcher=null,this._batch=null,this.bounds=null}destroy(){this.reset()}}])},33219,a=>{a.s(["f",0,class{constructor(a){this.items=Object.create(null);let{renderer:b,type:c,onUnload:d,priority:e,name:f}=a;this._renderer=b,b.gc.addResourceHash(this,"items",c,e??0),this._onUnload=d,this.name=f}add(a){return!this.items[a.uid]&&(this.items[a.uid]=a,a.once("unload",this.remove,this),a._gcLastUsed=this._renderer.gc.now,!0)}remove(a,...b){if(!this.items[a.uid])return;let c=a._gpuData[this._renderer.uid];c&&(this._onUnload?.(a,...b),a.off("unload",this.remove,this),c.destroy(),a._gpuData[this._renderer.uid]=null,this.items[a.uid]=null)}removeAll(...a){Object.values(this.items).forEach(b=>b&&this.remove(b,...a))}destroy(...a){this.removeAll(...a),this.items=Object.create(null),this._renderer=null,this._onUnload=null}}])}]);})()