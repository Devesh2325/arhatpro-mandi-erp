// Starter blog posts about everyday mandi work, in English and Hindi. Published once, when the
// blog has no posts yet (see seedStarterBlogPosts in db.js); after that they are ordinary posts
// the super admin can edit or delete in Super Admin → Blog.
// Rates differ from state to state, so the posts use clearly marked example figures only.

const AUTHOR = 'ArhatPro Team';

const POSTS = [
  // ---------------------------------------------------------------- 1. Commission
  {
    slug: 'arhat-commission-calculation',
    language: 'en',
    title: 'How to calculate arhat commission correctly',
    excerpt: 'Commission is the commission agent\'s main income. A simple way to work it out on every sale, and the mistakes that quietly cost money.',
    seo_description: 'How a mandi commission agent (arhatiya) calculates commission on gross sale value, with a worked example and common mistakes.',
    body: `The commission agent (arhatiya) earns a commission on every lot sold for a farmer. It sounds simple, but small slips on a busy day add up over a season.

## What commission is charged on

Commission is normally a percentage of the **gross sale value**: the quantity sold multiplied by the rate the buyer agreed to. It is worked out before other charges are taken off.

The percentage, and who pays it (the farmer, the buyer, or both), depends on your state's mandi rules and on local custom. Check the current notification of your mandi board before you fix your rate.

## A worked example

*The figures below are only an example.*

- Tomatoes sold: 50 crates of 25 kg = 1,250 kg
- Rate: ₹20 per kg
- Gross sale value: 1,250 × 20 = **₹25,000**
- Commission at an example rate of 6%: 25,000 × 6 / 100 = **₹1,500**

If the commission is taken from the farmer, it appears as a deduction on the kisan patti. If it is charged to the buyer, it is added to the buyer's bill instead.

## Common mistakes

1. **Charging commission on the net amount** after labour and freight are taken off. This lowers your income on every lot.
2. **Rounding each line by hand.** Round once, on the final figure.
3. **Forgetting lots sold on credit.** Commission is earned when the sale is made, not when the buyer pays.
4. **Different rates for the same produce** because the rate lives in someone's memory, not in one place.

## Keep it consistent

Set your commission rate once and let every sale use it. In ArhatPro you set it in **Settings → Rates & charges**; every sale and kisan patti then uses the same rate, and the patti shows the farmer exactly how the commission was worked out.`
  },
  {
    slug: 'arhat-commission-kaise-nikale',
    language: 'hi',
    title: 'आढ़त कमीशन सही तरीके से कैसे निकालें',
    excerpt: 'कमीशन आढ़ती की मुख्य कमाई है। हर बिक्री पर इसे निकालने का आसान तरीका, और वो गलतियाँ जिनसे चुपचाप पैसा कम होता है।',
    seo_description: 'मंडी आढ़ती कुल बिक्री पर कमीशन कैसे निकालें: उदाहरण के साथ आसान तरीका और आम गलतियाँ।',
    body: `आढ़ती को किसान का हर लॉट बेचने पर कमीशन मिलता है। सुनने में आसान है, पर भीड़ वाले दिन छोटी गलतियाँ पूरे सीज़न में बड़ी रकम बन जाती हैं।

## कमीशन किस रकम पर लगता है

कमीशन आमतौर पर **कुल बिक्री (gross sale)** का प्रतिशत होता है: बिकी हुई मात्रा × खरीदार से तय भाव। यह बाकी खर्च काटने से पहले निकाला जाता है।

कमीशन कितने प्रतिशत होगा और कौन देगा (किसान, खरीदार या दोनों), यह आपके राज्य के मंडी नियमों और स्थानीय रिवाज़ पर निर्भर है। अपना रेट तय करने से पहले मंडी बोर्ड की ताज़ा अधिसूचना ज़रूर देखें।

## एक उदाहरण

*नीचे दिए आंकड़े सिर्फ उदाहरण हैं।*

- टमाटर बिका: 25 किलो के 50 क्रेट = 1,250 किलो
- भाव: ₹20 प्रति किलो
- कुल बिक्री: 1,250 × 20 = **₹25,000**
- उदाहरण के लिए 6% कमीशन: 25,000 × 6 / 100 = **₹1,500**

अगर कमीशन किसान से लिया जाता है, तो यह किसान पट्टी में कटौती के रूप में दिखेगा। अगर खरीदार से लिया जाता है, तो खरीदार के बिल में जुड़ेगा।

## आम गलतियाँ

1. **मज़दूरी और भाड़ा काटने के बाद बची रकम पर कमीशन लगाना।** इससे हर लॉट पर आपकी कमाई घटती है।
2. **हर लाइन को हाथ से राउंड करना।** राउंड सिर्फ आखिरी रकम पर करें।
3. **उधार बिक्री को भूल जाना।** कमीशन बिक्री के समय बनता है, पैसा आने के समय नहीं।
4. **एक ही माल पर अलग-अलग रेट**, क्योंकि रेट किसी एक जगह लिखा नहीं, किसी की याद में है।

## एक जैसा हिसाब रखें

कमीशन रेट एक बार तय करें और हर बिक्री में वही लगे। ArhatPro में यह **सेटिंग्स → रेट और कटौती** में सेट होता है; फिर हर बिक्री और किसान पट्टी उसी रेट से बनती है, और पट्टी में किसान को साफ दिखता है कि कमीशन कैसे निकला।`
  },

  // ---------------------------------------------------------------- 2. Kisan patti
  {
    slug: 'kisan-patti-guide',
    language: 'en',
    title: 'Kisan patti: what it should show and why it matters',
    excerpt: 'The sale bill you give the farmer decides whether they come back next season. What a clear kisan patti contains, line by line.',
    seo_description: 'What a kisan patti (farmer sale bill) should contain: gross sale, commission, labour, freight, advances and net payable.',
    body: `The kisan patti is the sale statement the commission agent gives the farmer after their produce is sold. For many farmers it is the only record of what they earned from a trip to the mandi. A clear patti builds trust; a confusing one starts arguments.

## What a good patti shows

1. **Farmer's name, village and date**, and the lot or vehicle it belongs to.
2. **Each sale**: produce, quantity (crates, bags or kg), rate and amount.
3. **Gross sale value**: the total of all sales.
4. **Deductions**, each on its own line: commission; labour (hamali / palledari) and weighing; freight paid on the farmer's behalf; any advance already given; other charges your state's rules allow.
5. **Net amount payable** to the farmer.
6. **What has been paid** (cash, bank or UPI) and **what is still due**.

## Why each line should be separate

When all deductions are added into one number, the farmer cannot check it, and you cannot explain it later. Separate lines answer most questions before they are asked.

## Settle quickly

Many states set a time within which the farmer must be paid after the sale. Check your mandi board's rules. Even where no rule applies, quick and clear settlement is what makes farmers bring their next load to you.

## In ArhatPro

Once a lot is sold, open **Farmer Accounts**, pick the farmer and the lot, and the patti is filled in from the sales, rates and charges already entered. You can print it or share it on WhatsApp, and the payment you record goes straight into the farmer's account and the cash book.`
  },
  {
    slug: 'kisan-patti-kya-hai',
    language: 'hi',
    title: 'किसान पट्टी: इसमें क्या होना चाहिए और क्यों',
    excerpt: 'किसान को दिया गया बिक्री का हिसाब तय करता है कि वो अगले सीज़न फिर आएगा या नहीं। साफ किसान पट्टी में क्या-क्या हो, लाइन दर लाइन।',
    seo_description: 'किसान पट्टी में क्या होना चाहिए: कुल बिक्री, कमीशन, मज़दूरी, भाड़ा, एडवांस और किसान को देय रकम।',
    body: `किसान पट्टी वो हिसाब है जो आढ़ती माल बिकने के बाद किसान को देता है। कई किसानों के लिए मंडी के चक्कर की कमाई का यही एक लिखित रिकॉर्ड होता है। साफ पट्टी भरोसा बनाती है; उलझी हुई पट्टी झगड़ा।

## अच्छी पट्टी में क्या दिखे

1. **किसान का नाम, गाँव और तारीख**, और किस लॉट या गाड़ी का माल है।
2. **हर बिक्री**: माल, मात्रा (क्रेट, बोरी या किलो), भाव और रकम।
3. **कुल बिक्री**: सारी बिक्री का जोड़।
4. **कटौतियाँ**, हर एक अलग लाइन में: कमीशन; हम्माली / पल्लेदारी और तुलाई; किसान की तरफ से दिया गया भाड़ा; किसान को पहले दिया गया एडवांस; राज्य के नियमों के अनुसार बाकी खर्चे।
5. **किसान को देय शुद्ध रकम।**
6. **कितना दे दिया** (नकद, बैंक या UPI) और **कितना बाकी है।**

## हर कटौती अलग लाइन में क्यों

जब सारी कटौतियाँ जोड़कर एक ही रकम लिख दी जाती है, तो किसान उसे जाँच नहीं पाता और बाद में आप भी समझा नहीं पाते। अलग-अलग लाइनें ज़्यादातर सवालों का जवाब पहले ही दे देती हैं।

## भुगतान जल्दी करें

कई राज्यों में बिक्री के बाद किसान को भुगतान करने की समय-सीमा तय है। अपने मंडी बोर्ड के नियम देखें। जहाँ नियम न भी हो, वहाँ भी जल्दी और साफ भुगतान ही किसान को अगली बार आपके पास लाता है।

## ArhatPro में

लॉट बिकने के बाद **किसान हिसाब** खोलें, किसान और लॉट चुनें, और पट्टी पहले से भरी बिक्री, रेट और खर्चों से अपने-आप बन जाती है। इसे प्रिंट करें या WhatsApp पर भेजें; जो भुगतान आप दर्ज करते हैं वो सीधे किसान के खाते और रोकड़ बही में जाता है।`
  },

  // ---------------------------------------------------------------- 3. Crates
  {
    slug: 'crate-hisaab',
    language: 'en',
    title: 'Keeping track of crates: stop losing them every season',
    excerpt: 'Plastic crates cost real money, and they leave the shop with every buyer. A simple system for knowing who has how many.',
    seo_description: 'How fruit and vegetable commission agents can track plastic crates given to buyers and farmers and recover them.',
    body: `In fruit and vegetable mandis, produce often arrives and leaves in plastic crates. Each crate is a small cost, but a shop can have thousands in circulation, and a few lost from every buyer every week adds up to a large loss by the end of the season.

## Where crates go missing

- A buyer takes produce in your crates and returns fewer than he took.
- Crates go back with a farmer's truck and are never counted.
- Nobody writes down returns, so nobody knows who still owes crates.

## A simple system

1. **Count crates out on every sale.** Write the number of crates against the buyer on the same bill as the produce.
2. **Count crates in when they come back**, against the same buyer.
3. **Keep a running balance per party.** Crates out minus crates in = crates the party still holds.
4. **Check the list every week** and call the parties with the largest balances.
5. **Agree a rule** for crates that never come back, for example charging a fixed amount per crate, and tell buyers in advance.

## Why it belongs with the money account

When the crate balance sits next to the money the buyer owes, both get settled in the same call. A buyer who has cleared his dues but still holds 40 crates is easy to spot.

## In ArhatPro

Crates sent with each sale are recorded on the sale itself. **Buyer Udhaar → Crates Ledger** shows the crates each buyer and farmer still holds, so the weekly follow-up takes minutes instead of an afternoon with the register.`
  },
  {
    slug: 'crate-ka-hisaab',
    language: 'hi',
    title: 'क्रेट का हिसाब: हर सीज़न क्रेट गुम होना बंद करें',
    excerpt: 'प्लास्टिक क्रेट में असली पैसा लगता है, और ये हर खरीदार के साथ दुकान से बाहर जाते हैं। किसके पास कितने क्रेट हैं, यह जानने का आसान तरीका।',
    seo_description: 'फल-सब्ज़ी आढ़ती खरीदारों और किसानों को दिए प्लास्टिक क्रेट का हिसाब कैसे रखें और वापस कैसे लें।',
    body: `फल-सब्ज़ी मंडी में माल अक्सर प्लास्टिक क्रेट में आता-जाता है। एक क्रेट की कीमत छोटी लगती है, पर एक दुकान के हज़ारों क्रेट बाहर घूमते हैं, और हर हफ्ते हर खरीदार से कुछ क्रेट गुम होना सीज़न के अंत तक बड़ा नुकसान बन जाता है।

## क्रेट कहाँ गुम होते हैं

- खरीदार आपके क्रेट में माल ले गया और जितने ले गया उससे कम लौटाए।
- क्रेट किसान की गाड़ी के साथ वापस चले गए और गिने ही नहीं गए।
- वापसी कोई लिखता नहीं, इसलिए किसी को पता नहीं कि किस पर कितने क्रेट बाकी हैं।

## आसान तरीका

1. **हर बिक्री पर जाने वाले क्रेट गिनें।** माल के उसी बिल पर खरीदार के नाम क्रेट की गिनती लिखें।
2. **वापस आने पर क्रेट गिनें**, उसी खरीदार के नाम।
3. **हर पार्टी का चालू बैलेंस रखें।** गए क्रेट − लौटे क्रेट = पार्टी के पास बाकी क्रेट।
4. **हर हफ्ते सूची देखें** और जिन पर सबसे ज़्यादा क्रेट बाकी हैं उन्हें फोन करें।
5. **एक नियम तय करें** उन क्रेट के लिए जो कभी नहीं लौटते, जैसे प्रति क्रेट तय रकम लेना, और खरीदारों को पहले से बता दें।

## पैसे के खाते के साथ क्यों

जब क्रेट का बैलेंस खरीदार के पैसे के बकाया के साथ दिखता है, तो दोनों एक ही फोन में निपट जाते हैं। जिस खरीदार ने पैसा चुका दिया पर 40 क्रेट अभी भी उसके पास हैं, वो तुरंत दिख जाता है।

## ArhatPro में

हर बिक्री के साथ गए क्रेट उसी बिक्री में दर्ज होते हैं। **व्यापारी उधार → क्रेट खाता** में दिखता है कि किस खरीदार और किसान के पास कितने क्रेट बाकी हैं, तो हफ्ते की वसूली रजिस्टर के साथ पूरी दोपहर की जगह कुछ मिनट में हो जाती है।`
  },

  // ---------------------------------------------------------------- 4. Buyer udhaar
  {
    slug: 'buyer-udhaar-collection',
    language: 'en',
    title: 'Buyer udhaar: how to give credit without losing control',
    excerpt: 'Most mandi sales are on credit. Simple habits that keep udhaar from turning into bad debt.',
    seo_description: 'How mandi commission agents can manage buyer credit (udhaar): limits, ageing, reminders and interest.',
    body: `In most mandis a large share of sales is on credit: the retailer or trader takes the produce today and pays in a few days. Credit keeps business moving, but the commission agent usually has to pay the farmer before the buyer pays him. Every rupee stuck with a buyer is a rupee of your own money.

## Know the age of every balance

The total a buyer owes tells only half the story. ₹50,000 due from last week is normal; ₹50,000 due for 60 days is a warning. Look at **how old** each balance is:

- 0–7 days: normal business
- 8–30 days: remind politely
- over 30 days: call, and think twice before giving more credit

The right limits depend on your trade and your buyers. Fix them once and apply them to everyone.

## Habits that help

1. **Give every buyer a credit limit** and look at it before a big sale.
2. **Send a statement**, not a vague reminder. A buyer who sees each bill and payment pays faster and argues less.
3. **Record part payments the same day.** A wrong balance makes the next call awkward.
4. **Agree interest terms in advance** if you charge interest on late payments, and apply them the same way for everyone.

## A weekly 15-minute routine

Every week, sort buyers by the oldest balance, send statements to the top ten, and note what each one promised. Next week, start with those promises.

## In ArhatPro

**Buyer Udhaar** shows each buyer's balance, and the ageing view shows how old it is. A buyer's statement can be shared on WhatsApp in a tap. The **Today** screen also tells you every morning how much is overdue and from how many buyers.`
  },
  {
    slug: 'kharidar-udhaar-vasooli',
    language: 'hi',
    title: 'खरीदार का उधार: क्रेडिट दें, पर कंट्रोल न खोएँ',
    excerpt: 'मंडी में ज़्यादातर बिक्री उधार पर होती है। कुछ आसान आदतें जो उधार को डूबे पैसे में बदलने से रोकती हैं।',
    seo_description: 'मंडी आढ़ती खरीदारों का उधार कैसे संभालें: लिमिट, पुराना बकाया, याद दिलाना और ब्याज।',
    body: `ज़्यादातर मंडियों में बिक्री का बड़ा हिस्सा उधार पर होता है: खुदरा व्यापारी आज माल ले जाता है और कुछ दिन में पैसा देता है। उधार से कारोबार चलता है, पर आढ़ती को अक्सर किसान को पैसा पहले देना पड़ता है, खरीदार से बाद में आता है। खरीदार के पास अटका हर रुपया आपका अपना पैसा है।

## हर बकाये की उम्र जानें

खरीदार पर कुल कितना बाकी है, यह आधी बात है। पिछले हफ्ते का ₹50,000 बकाया आम बात है; 60 दिन पुराना ₹50,000 खतरे की घंटी है। देखें कि हर बकाया **कितना पुराना** है:

- 0–7 दिन: सामान्य कारोबार
- 8–30 दिन: शालीनता से याद दिलाएँ
- 30 दिन से ज़्यादा: फोन करें, और नया उधार देने से पहले सोचें

सही सीमा आपके कारोबार और खरीदारों पर निर्भर है। एक बार तय करें और सब पर एक जैसा लागू करें।

## काम की आदतें

1. **हर खरीदार की उधार सीमा तय करें** और बड़ी बिक्री से पहले देख लें।
2. **खाते का स्टेटमेंट भेजें**, सिर्फ "पैसे भेज दो" नहीं। जो खरीदार हर बिल और भुगतान देखता है वो जल्दी देता है और कम बहस करता है।
3. **आंशिक भुगतान उसी दिन दर्ज करें।** गलत बैलेंस अगला फोन मुश्किल बना देता है।
4. **ब्याज की शर्त पहले तय करें**, अगर आप देरी पर ब्याज लेते हैं, और सब पर एक जैसा लगाएँ।

## हर हफ्ते 15 मिनट

हर हफ्ते खरीदारों को सबसे पुराने बकाये के हिसाब से लगाएँ, ऊपर के दस को स्टेटमेंट भेजें, और हर एक का वादा लिख लें। अगले हफ्ते उन्हीं वादों से शुरुआत करें।

## ArhatPro में

**व्यापारी उधार** में हर खरीदार का बैलेंस दिखता है, और aging व्यू में दिखता है कि बकाया कितना पुराना है। खरीदार का स्टेटमेंट एक टैप में WhatsApp पर जाता है। **आज** स्क्रीन भी हर सुबह बताती है कि कितना उधार समय से ऊपर है और कितने खरीदारों पर।`
  },

  // ---------------------------------------------------------------- 5. Market fee
  {
    slug: 'apmc-market-fee-explained',
    language: 'en',
    title: 'APMC market fee and other mandi charges, explained simply',
    excerpt: 'Market fee, development cess, labour, weighing: which charges apply, who usually pays, and how to keep them right on every bill.',
    seo_description: 'A simple guide to APMC market fee and other statutory mandi charges, and how commission agents should show them on bills.',
    body: `Sales of notified produce inside a regulated market (APMC mandi) usually attract a **market fee** charged by the market committee. Many states add other charges as well, such as a development fee or cess. On top of these come the trade's own charges: labour, weighing, loading and so on.

## The charges are set by your state

Agricultural marketing is regulated by each state, so the names, rates, which produce they apply to, and who pays them differ from state to state and change from time to time. This article does not list rates: always take them from the **current notification of your state mandi board or market committee**.

## Two kinds of charges

1. **Statutory charges**: market fee, development cess and similar. They are worked out on the sale value and paid to the market committee. In many places the buyer bears them, and the commission agent collects them on the bill and deposits them.
2. **Trade charges**: commission, labour (hamali / palledari), weighing, loading, unloading. These depend on your market's rules and custom, and may fall on the farmer, the buyer, or be split.

## Keep them right on every bill

- Show every charge on its own line, with its rate.
- Use one set of rates for everyone, kept in one place.
- When the board changes a rate, change it once, from a fixed date.
- Keep the market fee you collect separate from your own income: it is money you hold for the committee.

## In ArhatPro

**Settings → Rates & charges** holds your market fee and other statutory rates, and the extra charges you use. Each sale bill and kisan patti then applies the right charge to the right party, and the reports show how much market fee was collected for any period.`
  },
  {
    slug: 'mandi-shulk-apmc',
    language: 'hi',
    title: 'मंडी शुल्क और बाकी मंडी खर्चे, आसान भाषा में',
    excerpt: 'मंडी शुल्क, विकास शुल्क, हम्माली, तुलाई: कौन-से खर्चे लगते हैं, आमतौर पर कौन देता है, और हर बिल में इन्हें सही कैसे रखें।',
    seo_description: 'APMC मंडी शुल्क और बाकी वैधानिक खर्चों की आसान गाइड, और आढ़ती इन्हें बिल में कैसे दिखाएँ।',
    body: `नियंत्रित मंडी (APMC) के अंदर अधिसूचित माल की बिक्री पर आमतौर पर मार्केट कमेटी का **मंडी शुल्क** लगता है। कई राज्य इसके साथ विकास शुल्क या सेस जैसे दूसरे शुल्क भी लेते हैं। इनके ऊपर कारोबार के अपने खर्चे होते हैं: हम्माली, तुलाई, लदाई वगैरह।

## खर्चे आपका राज्य तय करता है

कृषि विपणन हर राज्य अपने नियमों से चलाता है, इसलिए शुल्कों के नाम, दरें, किस माल पर लगेंगे और कौन देगा, यह राज्य-दर-राज्य अलग है और समय-समय पर बदलता है। इस लेख में दरें नहीं दी गई हैं: दरें हमेशा **अपने राज्य मंडी बोर्ड या मार्केट कमेटी की ताज़ा अधिसूचना** से लें।

## दो तरह के खर्चे

1. **वैधानिक शुल्क**: मंडी शुल्क, विकास शुल्क और इसी तरह के। ये बिक्री की रकम पर निकलते हैं और मार्केट कमेटी को जमा होते हैं। कई जगह यह खरीदार देता है, और आढ़ती बिल पर वसूलकर जमा करता है।
2. **कारोबारी खर्चे**: कमीशन, हम्माली / पल्लेदारी, तुलाई, लदाई, उतराई। ये आपकी मंडी के नियम और रिवाज़ पर निर्भर हैं, और किसान, खरीदार या दोनों पर पड़ सकते हैं।

## हर बिल में सही रखें

- हर खर्चा अलग लाइन में, उसकी दर के साथ दिखाएँ।
- सबके लिए एक ही दरें रखें, एक ही जगह लिखी हुई।
- जब बोर्ड दर बदले, तो एक बार बदलें, एक तय तारीख से।
- वसूला गया मंडी शुल्क अपनी कमाई से अलग रखें: यह कमेटी का पैसा है जो आपके पास रखा है।

## ArhatPro में

**सेटिंग्स → रेट और कटौती** में आपका मंडी शुल्क, बाकी वैधानिक दरें और आपके अतिरिक्त खर्चे रहते हैं। फिर हर बिक्री बिल और किसान पट्टी सही खर्चा सही पार्टी पर लगाती है, और रिपोर्ट में दिखता है कि किसी भी अवधि में कितना मंडी शुल्क वसूला गया।`
  },

  // ---------------------------------------------------------------- 6. Rokad
  {
    slug: 'rokad-cash-book-daily',
    language: 'en',
    title: 'Rokad (cash book): close every day with the right cash',
    excerpt: 'A mandi shop handles a lot of cash. A daily routine that makes the cash in the drawer match the book, every evening.',
    seo_description: 'How a mandi shop can keep its rokad (daily cash book) so the cash in hand matches the book every evening.',
    body: `A mandi shop takes cash from buyers, pays farmers, drivers and labour, and spends on small expenses all day. If the cash book (rokad) is written up at night from memory, the drawer and the book rarely agree, and nobody can say where the difference went.

## The daily cash equation

**Opening cash + cash received − cash paid = closing cash**

The closing cash of today is the opening cash of tomorrow. If the cash you count in the evening does not match the closing figure, something was not written down.

## Habits that keep it right

1. **Write each entry when the money moves**, not at the end of the day.
2. **Keep cash and bank separate.** A UPI or bank payment is not cash in the drawer, so record it in the bank book.
3. **Every payment has a name**: which farmer, buyer, driver or expense head.
4. **Count the cash every evening** and compare it with the closing figure. Find small differences the same day; tomorrow they are much harder to find.
5. **Do not mix personal and shop money.** If the owner takes cash home, record it as a withdrawal.

## Why it matters beyond the drawer

The cash book feeds the farmer and buyer accounts and, in the end, your trial balance and balance sheet. A clean rokad makes the year-end work with your accountant much shorter.

## In ArhatPro

Cash received on a sale, or paid on a kisan patti, goes into **Cash & Bank** by itself. You add only the other cash in and out: expenses, driver payments, withdrawals. The screen shows the opening, the money in and out, and the closing cash for any day, in cash or bank.`
  },
  {
    slug: 'rokad-bahi-roz-ka-hisaab',
    language: 'hi',
    title: 'रोकड़ बही: हर दिन सही नकद के साथ बंद करें',
    excerpt: 'मंडी की दुकान में नकद का लेन-देन बहुत होता है। रोज़ का एक तरीका जिससे शाम को गल्ले का नकद और बही का हिसाब मिल जाए।',
    seo_description: 'मंडी की दुकान रोकड़ बही कैसे रखे ताकि हर शाम हाथ का नकद और बही बराबर हो।',
    body: `मंडी की दुकान दिन भर खरीदारों से नकद लेती है, किसानों, ड्राइवरों और मज़दूरों को देती है, और छोटे-मोटे खर्चे करती है। अगर रोकड़ बही रात को याद से लिखी जाए, तो गल्ला और बही कम ही मिलते हैं, और कोई नहीं बता पाता कि फर्क कहाँ गया।

## रोज़ का नकद का हिसाब

**शुरुआती नकद + आया नकद − गया नकद = बचा नकद**

आज का बचा नकद कल का शुरुआती नकद है। अगर शाम को गिना हुआ नकद बचे नकद से नहीं मिलता, तो कुछ लिखा नहीं गया।

## सही रखने की आदतें

1. **पैसा जिस समय आए-जाए, उसी समय लिखें**, दिन के अंत में नहीं।
2. **नकद और बैंक अलग रखें।** UPI या बैंक भुगतान गल्ले का नकद नहीं है, उसे बैंक बही में लिखें।
3. **हर भुगतान के साथ नाम**: कौन-सा किसान, खरीदार, ड्राइवर या खर्चे का खाता।
4. **हर शाम नकद गिनें** और बचे नकद से मिलाएँ। छोटा फर्क उसी दिन ढूँढें; कल वो ढूँढना बहुत मुश्किल होगा।
5. **घर और दुकान का पैसा न मिलाएँ।** मालिक नकद घर ले जाए तो उसे निकासी के रूप में लिखें।

## गल्ले से आगे क्यों ज़रूरी

रोकड़ बही से ही किसान और खरीदार के खाते बनते हैं, और आखिर में आपका ट्रायल बैलेंस और बैलेंस शीट। साफ रोकड़ से साल के अंत में CA के साथ काम बहुत छोटा हो जाता है।

## ArhatPro में

बिक्री पर आया नकद, या किसान पट्टी पर दिया नकद, अपने-आप **रोकड़ और बैंक** में चला जाता है। आप सिर्फ बाकी लेन-देन जोड़ते हैं: खर्चे, ड्राइवर का भुगतान, निकासी। स्क्रीन पर किसी भी दिन का शुरुआती नकद, आया-गया पैसा और बचा नकद दिखता है, नकद या बैंक दोनों में।`
  },

  // ---------------------------------------------------------------- 7. Freight
  {
    slug: 'truck-freight-advance',
    language: 'en',
    title: 'Truck freight and advances: settle every load cleanly',
    excerpt: 'Freight is often paid at the gate and recovered later. How to record it so it is never paid twice or forgotten.',
    seo_description: 'How mandi commission agents should record truck freight and driver advances and recover them on the kisan patti.',
    body: `When a farmer's load arrives, the commission agent often pays the truck driver's freight on the spot, sometimes as a full payment and sometimes as an advance with the rest paid later. That money is then recovered from the farmer when the produce is sold. If any step is not written down, the freight is either paid twice or never recovered.

## Three things to record for every vehicle

1. **The vehicle and driver**: truck number and driver's name or phone.
2. **The freight agreed** for the trip.
3. **What was paid, and when**: advance at arrival, balance later.

## Recovering it from the farmer

Freight paid on the farmer's behalf belongs on the kisan patti as a deduction, on its own line. If the load is shared by several farmers, agree how the freight is divided before you pay it, and apply the same split on every patti.

## Common slips

- An advance is paid from the cash drawer but never written against the driver.
- The balance is paid later by a different person, who does not know about the advance.
- Freight is deducted on the patti, but the driver's account still shows it as due.

## In ArhatPro

On **New Entry**, record the truck number, the freight and any advance paid at the gate. The advance goes into the cash book and the driver's account; **Buyer Udhaar → Driver Ledger** shows what is still due to each driver, and the freight is carried to the farmer's kisan patti when the lot is settled.`
  },
  {
    slug: 'gaadi-bhada-aur-advance',
    language: 'hi',
    title: 'गाड़ी भाड़ा और एडवांस: हर गाड़ी का साफ हिसाब',
    excerpt: 'भाड़ा अक्सर गेट पर दिया जाता है और बाद में काटा जाता है। इसे ऐसे लिखें कि न दो बार दिया जाए, न भूला जाए।',
    seo_description: 'मंडी आढ़ती गाड़ी भाड़ा और ड्राइवर एडवांस कैसे दर्ज करें और किसान पट्टी में कैसे काटें।',
    body: `जब किसान का माल आता है, तो आढ़ती अक्सर ड्राइवर का भाड़ा मौके पर दे देता है, कभी पूरा और कभी एडवांस, बाकी बाद में। फिर माल बिकने पर यह पैसा किसान से काटा जाता है। अगर कोई भी कदम लिखा न जाए, तो भाड़ा या तो दो बार चला जाता है या कभी वापस नहीं आता।

## हर गाड़ी के लिए तीन बातें लिखें

1. **गाड़ी और ड्राइवर**: गाड़ी नंबर और ड्राइवर का नाम या फोन।
2. **तय भाड़ा** उस चक्कर का।
3. **कितना दिया और कब**: आने पर एडवांस, बाकी बाद में।

## किसान से वसूली

किसान की तरफ से दिया गया भाड़ा किसान पट्टी में अलग लाइन में कटौती के रूप में आता है। अगर एक गाड़ी में कई किसानों का माल है, तो भाड़ा देने से पहले तय करें कि किसके हिस्से कितना आएगा, और हर पट्टी में वही बँटवारा लगाएँ।

## आम चूक

- गल्ले से एडवांस दिया गया पर ड्राइवर के नाम लिखा नहीं गया।
- बाकी भाड़ा बाद में किसी और ने दिया, जिसे एडवांस की खबर नहीं थी।
- पट्टी में भाड़ा कट गया, पर ड्राइवर के खाते में अभी भी बाकी दिख रहा है।

## ArhatPro में

**नई एंट्री** में गाड़ी नंबर, भाड़ा और गेट पर दिया एडवांस दर्ज करें। एडवांस रोकड़ बही और ड्राइवर के खाते में जाता है; **व्यापारी उधार → चालक/भाड़ा खाता** में दिखता है कि किस ड्राइवर का कितना बाकी है, और लॉट का हिसाब होने पर भाड़ा किसान पट्टी में आ जाता है।`
  },

  // ---------------------------------------------------------------- 8. Going digital
  {
    slug: 'digital-bahi-for-mandi',
    language: 'en',
    title: 'Moving your mandi bahi to the phone: a practical start',
    excerpt: 'You do not have to change everything at once. A step-by-step way to move from paper registers to software without disturbing the season.',
    seo_description: 'A practical, step-by-step way for mandi commission agents to move from paper bahi-khata to mandi software.',
    body: `Paper bahi-khata has served mandis for generations, and the people who keep it know every party by heart. The trouble starts when the business grows: more buyers on credit, more crates out, more people writing in the same register, and month-end totals that take days.

## What changes when the books are digital

- Totals, balances and pattis are worked out by themselves, without re-adding columns.
- A buyer's statement or a kisan patti can be sent on WhatsApp in seconds.
- The owner can see the day's sales, cash and udhaar from anywhere.
- The accountant gets a trial balance and balance sheet instead of a pile of registers.

## Start small

1. **Pick a quiet week** to begin, not the peak of the season.
2. **Enter your parties first**: farmers and buyers you deal with regularly, with their phone numbers.
3. **Enter opening balances**: cash in hand, bank balance, and what each buyer owes today.
4. **Run paper and software side by side** for a week or two, and compare the evening totals.
5. **Move one job at a time**: first entries and sales, then pattis, then cash book.
6. **Give the munim the phone**, not just the owner. The person who writes the bahi today should be the one using the software.

## What to look for in software

It should speak the language of your shop (Hindi and English), work on a phone, use your own words such as arhat, patti, rokad and udhaar, and let you print or share bills in the format your parties already know.

ArhatPro was built around that flow: **New Entry → Sale → Kisan patti → Money**. You can try it free before you decide.`
  },
  {
    slug: 'digital-bahi-kyon-aur-kaise',
    language: 'hi',
    title: 'मंडी की बही फोन पर: शुरुआत कैसे करें',
    excerpt: 'सब कुछ एक साथ बदलने की ज़रूरत नहीं। सीज़न बिगाड़े बिना कागज़ के रजिस्टर से सॉफ्टवेयर पर आने का कदम-दर-कदम तरीका।',
    seo_description: 'मंडी आढ़ती कागज़ की बही-खाता से मंडी सॉफ्टवेयर पर कदम-दर-कदम कैसे आएँ।',
    body: `कागज़ की बही-खाता पीढ़ियों से मंडी का काम चला रही है, और जो इसे लिखते हैं वो हर पार्टी को ज़ुबानी जानते हैं। मुश्किल तब शुरू होती है जब कारोबार बढ़ता है: उधार वाले खरीदार बढ़ते हैं, बाहर क्रेट बढ़ते हैं, एक ही रजिस्टर में कई लोग लिखते हैं, और महीने का जोड़ लगाने में कई दिन लगते हैं।

## बही डिजिटल होने से क्या बदलता है

- जोड़, बैलेंस और पट्टियाँ अपने-आप बनती हैं, कॉलम दोबारा जोड़ने की ज़रूरत नहीं।
- खरीदार का स्टेटमेंट या किसान पट्टी कुछ सेकंड में WhatsApp पर जाती है।
- मालिक कहीं से भी दिन की बिक्री, नकद और उधार देख सकता है।
- CA को रजिस्टरों के ढेर की जगह ट्रायल बैलेंस और बैलेंस शीट मिलती है।

## छोटे से शुरू करें

1. **शुरुआत के लिए हल्का हफ्ता चुनें**, सीज़न का सबसे भारी समय नहीं।
2. **पहले पार्टियाँ जोड़ें**: जिन किसानों और खरीदारों से रोज़ काम होता है, उनके फोन नंबर के साथ।
3. **शुरुआती बैलेंस डालें**: हाथ का नकद, बैंक बैलेंस, और आज हर खरीदार पर कितना बाकी है।
4. **एक-दो हफ्ते कागज़ और सॉफ्टवेयर साथ चलाएँ**, और शाम का जोड़ मिलाएँ।
5. **एक-एक काम आगे बढ़ाएँ**: पहले एंट्री और बिक्री, फिर पट्टी, फिर रोकड़।
6. **फोन मुनीम के हाथ में दें**, सिर्फ मालिक के नहीं। जो आज बही लिखता है, सॉफ्टवेयर भी वही चलाए।

## सॉफ्टवेयर में क्या देखें

वो आपकी दुकान की भाषा बोले (हिंदी और अंग्रेज़ी), फोन पर चले, आपके अपने शब्द इस्तेमाल करे जैसे आढ़त, पट्टी, रोकड़ और उधार, और बिल उसी ढंग से प्रिंट या शेयर करे जिसे आपकी पार्टियाँ पहले से जानती हैं।

ArhatPro इसी क्रम पर बना है: **नई एंट्री → बिक्री → किसान पट्टी → पैसा**। फैसला करने से पहले आप इसे मुफ्त आज़मा सकते हैं।`
  }
];

module.exports = { STARTER_POSTS: POSTS, STARTER_AUTHOR: AUTHOR };
