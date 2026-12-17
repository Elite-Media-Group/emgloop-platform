import test from "node:test";
import assert from "node:assert/strict";
import {address,allowed,validate,delivery,stopWord,type MessageInput} from "../src/app/contact-center/message-policy"
const sms:MessageInput={id:"d692cdb2-58f2-4d74-912b-14df213cbbe7",channel:"sms",destination:"+12025550101",confirmed:true,subject:"",body:"Test message"}
test("outbound requires exact approved contact and consent",()=>{
assert.equal(address("sms","(202) 555-0101"),sms.destination)
assert(allowed(sms,sms.destination,sms.destination))
assert(!allowed({...sms,confirmed:false},sms.destination,sms.destination))
assert(!allowed(sms,sms.destination,null))
assert(!allowed(sms,"+12025550102",sms.destination))
assert(!allowed(sms,sms.destination,"+12025550102"))
})
test("email recipients and headers are bounded",()=>{
 const email:MessageInput={...sms,channel:"email",subject:"Test",destination:"team@example.com"}
 assert(allowed(email,"Team@example.com",email.destination))
 assert(!address("email","a@example.com,b@example.com"))
 assert(validate({...email,subject:"bad\nBcc: foo"}))
 assert(validate({...email,subject:""}))
})
test("check sensitive data, message length and unsafe links",()=>{
for(const body of ["","   ","example http://example.org","ssn","a".repeat(801)])assert(validate({...sms,body}))
assert.equal(validate({...sms,body:"https://example.org/docs"}),"")
})
test("separate acceptance, delivery and failure, recognize opt-out",()=>{
assert.equal(delivery("queued"),"Accepted");assert.equal(delivery("sent"),"Sent");assert.equal(delivery("delivered"),"Delivered");assert.equal(delivery("bounced"),"Failed");assert.equal(delivery("undelivered"),"Failed")
for(const s of [" STOP ","Unsubscribe","stopall","QUIT","opt out"])assert(stopWord(s))
assert(!stopWord("next stop"))
})
