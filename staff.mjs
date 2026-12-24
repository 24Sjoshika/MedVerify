import {loadEnvFile} from "node:process";
import {PrismaClient} from "@medverify/online";
import {hash} from "bcryptjs";
import {randomBytes} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {z} from "zod";
if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error("Run in a private interactive terminal.");
loadEnvFile(".env.neon");
const db=new PrismaClient();
const terminal=createInterface({input:process.stdin,output:process.stdout});
try{
 const email=z.email().parse((await terminal.question("Staff email for the online database > ")).trim().toLowerCase());
 if(email.endsWith("@example.com")||await db.user.findUnique({where:{email}}))throw Error();
 const role=z.enum(["ADMIN","REVIEWER"]).parse((await terminal.question("Role (ADMIN or REVIEWER) > ")).trim());
 if(await terminal.question("Type CREATE to add this staff login to Neon > ")==="CREATE"){
 const password=randomBytes(24).toString("base64url");
 await db.user.create({data:{email,role,passwordHash:await hash(password,12)}});
 console.log("Save this password in a password manager now. It will only appear once.\n"+password);
 }
}catch{console.error("No staff login confirmed. Check the connection, email, role and existing accounts.");process.exitCode=1}
finally{terminal.close();await db.$disconnect()}
