import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  resolve:{dedupe:['three']},
  optimizeDeps:{include:['three','three/addons/loaders/GLTFLoader.js','three/addons/environments/RoomEnvironment.js']},
  server:{
    watch:{ignored:['**/.work/**','**/release/**','**/art/**','**/recovery/**']},
  },
  // Preserve incoming bookmarks and their inspection parameters.
  plugins:[{
    name:'studio-bookmark',
    configureServer(server){
      server.middlewares.use((req,_res,next)=>{
        if(req.url)req.url=req.url.replace(/^\/three\.html(?=\?|$)/,'/index.html')
        next()
      })
    },
    enforce:'post',
    generateBundle(_,bundle){
      this.emitFile({type:'asset',fileName:'LICENSE',source:readFileSync('LICENSE','utf8')})
      const index=bundle['index.html']
      if(index?.type==='asset')this.emitFile({type:'asset',fileName:'three.html',source:index.source})
    }
  }],
  build:{
    target:'es2022',
    rolldownOptions:{output:{
      codeSplitting:{groups:[
        {name:'three',test:/node_modules[\\/]three[\\/]/},
        {name:'pose',test:/@babylonjs[\\/]core[\\/]Maths[\\/]/},
      ]}
    }}
  }
})
