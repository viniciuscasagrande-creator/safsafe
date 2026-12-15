import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { signToken } from '../auth.js'
import { audit } from '../audit.js'
import { loadOverrides, matrixFor } from '../permissions.js'
import { getPolicy } from '../security.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
export const authRouter=Router()
const DUMMY_HASH=bcrypt.hashSync('usuario-inexistente',12)
authRouter.post('/login',async(req,res)=>{
 const parsed=z.object({email:z.string().email(),password:z.string().min(1)}).safeParse(req.body);if(!parsed.success)return res.status(400).json({message:'Dados inválidos.'})
 const invalid=()=>res.status(401).json({message:'E-mail ou senha inválidos.'})
 const user=await prisma.user.findUnique({where:{email:parsed.data.email.toLowerCase()},include:{producer:true}})
 // Mesmo custo de bcrypt com ou sem usuário, para não revelar quais e-mails existem pelo tempo de resposta.
 if(!user){await bcrypt.compare(parsed.data.password,DUMMY_HASH);return invalid()}
 const policy=await getPolicy()
 if(user.lockedUntil&&user.lockedUntil.getTime()>Date.now()){
  const min=Math.ceil((user.lockedUntil.getTime()-Date.now())/60000)
  return res.status(423).json({message:`Acesso bloqueado por excesso de tentativas. Tente novamente em ${min} min ou peça o desbloqueio ao administrador.`})
 }
 if(!(await bcrypt.compare(parsed.data.password,user.passwordHash))){
  const failed=user.failedLogins+1
  const lock=policy.lockoutEnabled&&failed>=policy.lockoutAttempts
  await prisma.user.update({where:{id:user.id},data:lock?{failedLogins:0,lockedUntil:new Date(Date.now()+policy.lockoutMinutes*60000)}:{failedLogins:failed}})
  await audit(req,user.id,user.producerId,lock?'login.locked':'login.failed','auth',String(user.id),{attempt:failed},'failed')
  if(lock)return res.status(423).json({message:`Muitas tentativas incorretas. Acesso bloqueado por ${policy.lockoutMinutes} min.`})
  return invalid()
 }
 if(user.status!=='ativo')return invalid()
 await prisma.user.update({where:{id:user.id},data:{lastLogin:new Date(),failedLogins:0,lockedUntil:null}})
 const safe={id:user.id,name:user.name,email:user.email,role:user.role,producerId:user.producerId,status:user.status,lastLogin:new Date().toISOString()}
 await audit(req,user.id,user.producerId,'login','auth')
 await loadOverrides()
 res.json({token:signToken({id:user.id,name:user.name,email:user.email,role:user.role,producerId:user.producerId},policy.sessionHours),user:{...safe,permissions:matrixFor(user.role)}})
})
authRouter.get('/me',requireAuth,async(req:AuthRequest,res)=>{const u=await prisma.user.findUnique({where:{id:req.auth!.id},select:{id:true,name:true,email:true,role:true,producerId:true,status:true,lastLogin:true}});if(!u)return res.status(404).json({message:'Usuário não encontrado.'});await loadOverrides();res.json({...u,permissions:matrixFor(u.role)})})
