# agent-office

โต๊ะทำงานเอไอ — agent ส่งงานต่อกันเองผ่าน mailbox โดยมนุษย์ไม่ต้องเป็นตัวกลาง

## เริ่มใช้งาน

```bash
npm install
cp .env.example .env      # แล้วใส่ค่าจริง
npm run db:push
npm run seed
```

## ใช้งาน

```bash
npm run office:send -- "อยากได้หน้า login"
npm run office:run
```

## พัฒนา

```bash
npm run typecheck
npm test
```

## สถานะ

เฟส 0 — headless walking skeleton
เป้าหมาย: สั่งงาน 1 ครั้ง แล้ว Porter → Sober เดินเองจบ

ดูสเปกเต็มที่ `docs/superpowers/specs/2026-08-04-agent-office-design.md`
