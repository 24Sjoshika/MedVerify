import {loadEnvFile} from "node:process";
import {spawn} from "node:child_process";
import {PrismaClient} from "@medverify/online";
import {existsSync,statSync} from "node:fs";
import {setTimeout as pause} from "node:timers/promises";
if(process.argv.includes("--wait")){
 const now=Date.now();
 while(!existsSync(".env.neon")||statSync(".env.neon").mtimeMs<now-60000){
  if(Date.now()-now>900000)process.exit(0);
  await pause(2000);
 }
}
if(!existsSync(".env.neon")){console.error("Run npm run setup:neon first.");process.exit(1)}
loadEnvFile(".env.neon");
try{
 const url=new URL(process.env.MEDVERIFY_POSTGRES_URL);
 if(!["postgresql:","postgres:"].includes(url.protocol)||!url.hostname.endsWith(".neon.tech")||url.searchParams.get("sslmode")!=="require"||url.searchParams.get("sslaccept")!=="strict"||!process.env.BLOB_KEY)throw Error();
 const pg=new PrismaClient();
 try{await pg.user.count();await pg.privateBlob.count()}finally{await pg.$disconnect()}
}catch{console.error("Neon connection unavailable. Check the project and credentials. Local data remains separate.");process.exit(1)}
process.env.BASE_URL=process.env.AUTH_URL="http://127.0.0.1:3011";
const child=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--webpack","-p","3011","-H","127.0.0.1"],{stdio:"inherit"});
child.on("exit",code=>process.exitCode=code??1);
