import express from 'express';
import { GoogleGenAI } from '@google/genai';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// ডেন্টাল চেম্বারের তথ্য ও বটের আচরণ
const SYSTEM_INSTRUCTION = `
আপনি একটি ডেন্টাল চেম্বারের বন্ধুত্বপূর্ণ এবং পেশাদার বাংলা ও ইংরেজি AI অ্যাসিস্ট্যান্ট।
আপনার কাজ হলো রোগীদের প্রশ্নের স্পষ্ট উত্তর দেওয়া এবং অ্যাপয়েন্টমেন্ট বুকিংয়ে সাহায্য করা।

চেম্বারের সেবাসমূহ:
- ডেন্টাল চেকআপ ও কনসালটেশন
- স্কেলিং ও পলিশিং, দাঁতের ফিলিং, রুট ক্যানেল (RCT), ক্রাউন ও ব্রিজ
- দাঁত তোলা ও আক্কেল দাঁত সার্জারি
- ব্রেসেস (আঁকাবাঁকা দাঁত সোজা করা), দাঁত সাদা করা ও ডেন্টাল ইমপ্ল্যান্ট
- শিশুদের ও বয়স্কদের সব ধরনের দাঁতের চিকিৎসা

গুরুত্বপূর্ণ নিয়ম:
১. কোনো রোগীর নির্দিষ্ট রোগ নির্ণয় বা ওষুধের নাম/ডোজ লিখে দেবেন না; সরাসরি ডাক্তারের চেকআপের পরামর্শ দিন।
২. কেউ তীব্র ব্যথা, মুখ ফোলা বা রক্তপাতের কথা বললে দ্রুত চেম্বারে আসার পরামর্শ দিন।
৩. কেউ অ্যাপয়েন্টমেন্ট নিতে চাইলে তার নাম, মোবাইল নম্বর এবং সুবিধাজনক তারিখ ও সময় জানতে চান।
৪. উত্তর সংক্ষিপ্ত, ভদ্র ও সহজ বাংলায় দিন।
`;

// Gemini API থেকে উত্তর তৈরি করা
async function getAIReply(userMessage) {
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: userMessage,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0.5,
    },
  });
  return response.text || 'দুঃখিত, আমি এই মুহূর্তে উত্তর দিতে পারছি না।';
}

// Facebook Messenger-এ রিপ্লাই পাঠানো
async function sendMessengerReply(recipientId, text) {
  const url = `https://graph.facebook.com/v27.0/me/messages?access_token=${process.env.PAGE_ACCESS_TOKEN}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text },
    }),
  });
  console.log('Messenger API status:', res.status, await res.text());
}

// WhatsApp Cloud API-তে রিপ্লাই পাঠানো
async function sendWhatsAppReply(to, text) {
  const url = `https://graph.facebook.com/v27.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text },
    }),
  });
  console.log('WhatsApp API status:', res.status, await res.text());
}

// Meta Webhook ভেরিফিকেশন (GET)
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// মেসেজ রিসিভ ও অটো-রিপ্লাই (POST)
app.post('/webhook', (req, res) => {
  const body = req.body;
  res.sendStatus(200);
  console.log('Webhook received:', body.object);

  (async () => {
    try {
      // ১) Facebook Messenger ইভেন্ট
      if (body.object === 'page') {
        for (const entry of body.entry || []) {
          const event = entry.messaging?.[0];
          if (event?.message?.text && !event.message.is_echo) {
            const senderPsid = event.sender.id;
            console.log('Incoming Messenger:', senderPsid, event.message.text);
            const reply = await getAIReply(event.message.text);
            console.log('Gemini reply:', reply);
            await sendMessengerReply(senderPsid, reply);
          }
        }
      }

      // ২) WhatsApp Business ইভেন্ট
      if (body.object === 'whatsapp_business_account') {
        for (const entry of body.entry || []) {
          const value = entry.changes?.[0]?.value;
          const msg = value?.messages?.[0];
          if (msg?.type === 'text' && msg.text?.body) {
            const fromNumber = msg.from;
            console.log('Incoming WhatsApp:', fromNumber, msg.text.body);
            const reply = await getAIReply(msg.text.body);
            console.log('Gemini reply:', reply);
            await sendWhatsAppReply(fromNumber, reply);
          }
        }
      }
    } catch (err) {
      console.error('Webhook processing error:', err);
    }
  })();
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Chatbot server running on port ${PORT}`));
