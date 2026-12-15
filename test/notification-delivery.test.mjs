import test from 'node:test';
import assert from 'node:assert/strict';
import { sendGmailNotification, sendMicrosoftGraphNotification, sendMetaWhatsAppTemplate } from '../src/providers/notification-delivery.mjs';

function ok(body={id:'provider-message-1'}){return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});}

test('Gmail notification requires send scope and sends a plain-text MIME message through the fixed API host',async()=>{
 let request;const fetchImpl=async(url,options)=>{request={url:String(url),options};return ok();};
 await assert.rejects(()=>sendGmailNotification({accessToken:'token',scope:'gmail.readonly',recipient:'ops@example.com',subject:'Missing info',text:'Please reply',fetchImpl}),/GMAIL_SEND_SCOPE_REQUIRED/);
 const result=await sendGmailNotification({accessToken:'token',scope:'https://www.googleapis.com/auth/gmail.send',recipient:'ops@example.com',subject:'Missing info',text:'Please reply',fetchImpl});
 assert.equal(result.providerMessageId,'provider-message-1');assert.equal(request.url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
 const mime=Buffer.from(JSON.parse(request.options.body).raw,'base64url').toString('utf8');assert.match(mime,/To: ops@example.com/);const encodedBody=mime.split('\r\n\r\n').at(-1);assert.equal(Buffer.from(encodedBody,'base64').toString('utf8'),'Please reply');
});

test('Microsoft Graph notification sends only to the configured recipient and requires Mail.Send',async()=>{
 let request;const fetchImpl=async(url,options)=>{request={url:String(url),options};return new Response('',{status:202});};
 await assert.rejects(()=>sendMicrosoftGraphNotification({accessToken:'token',scope:'Mail.Read',recipient:'ops@example.com',subject:'Subject',text:'Body',fetchImpl}),/GRAPH_SEND_SCOPE_REQUIRED/);
 const result=await sendMicrosoftGraphNotification({accessToken:'token',scope:'Mail.Send',recipient:'ops@example.com',subject:'Subject',text:'Body',fetchImpl});
 assert.equal(result.providerMessageId,null);assert.equal(request.url,'https://graph.microsoft.com/v1.0/me/sendMail');
 const body=JSON.parse(request.options.body);assert.equal(body.message.toRecipients[0].emailAddress.address,'ops@example.com');assert.equal(body.saveToSentItems,false);
});

test('WhatsApp sends only an approved template with bounded text parameters',async()=>{
 let request;const fetchImpl=async(url,options)=>{request={url:String(url),options};return ok({messages:[{id:'wamid.123'}]});};
 const result=await sendMetaWhatsAppTemplate({accessToken:'token',phoneNumberId:'1234567890',recipient:'256700123456',templateName:'missing_information_request',templateLanguage:'en_US',parameters:['SHP-001','Send invoice'],fetchImpl});
 assert.equal(result.providerMessageId,'wamid.123');assert.equal(request.url,'https://graph.facebook.com/v27.0/1234567890/messages');
 const body=JSON.parse(request.options.body);assert.equal(body.template.components[0].parameters.length,2);assert.equal(body.to,'256700123456');
});
