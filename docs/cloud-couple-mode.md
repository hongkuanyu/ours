# OURS 双人云端空间

> 状态：客户端、Supabase 项目、活动事件、RLS、VAPID Secrets、通知 Edge Function 和 Cron 已配置。Local Mode 仍可直接使用。当前 Windows 网络访问 `*.supabase.co` 会被 TLS 重置，因此客户端双账号和真机推送仍需在 VPN 或自定义域名环境中验收。

## 已实现

- 邮箱 / 密码注册、登录、退出和会话恢复
- 创建双人空间、一次性邀请码、加入空间
- 每个空间最多 2 位活跃成员；邀请码 24 小时过期且单次使用
- Supabase Postgres RLS：只有当前空间成员能读取对应记录
- 私有 Bucket `ours-couple-media`，单张照片上限 16 MiB，并限制为常见图片 MIME 类型
- 用户点「创建空间并同步」「确认加入并同步」或「确认并开启双向同步」授权后，才同步记录和照片。
- 本地修改队列、联网恢复、自动同步和手动同步；关系日志通过 `ours-relationship-log-v1` 同步
- 关系日志中的日常、约会、吵架、和好和特别事件只对双人空间成员可见
- 版本冲突审阅：保留本机或使用云端，不做静默最后写入覆盖
- 未配置、未登录、离线、等待同步授权、同步中、冲突等状态都有明确 UI
- Local Mode 始终可用，不依赖 Supabase
- 服务端业务差分活动事件与幂等通知
- 多设备 Push Subscription、通知偏好、安静时间、隐私预览和失效订阅清理
- Service Worker 系统通知及登录后的业务详情深链

## 启用步骤

1. 在 Supabase 创建项目，并启用 Email 登录方式。
2. 打开 Supabase SQL Editor，完整执行 `supabase/schema.sql`。
3. 在 Supabase Project Settings 中找到 Project URL 和公开的 anon key。
4. 在 `cloud-config.js` 填写：

```js
window.OURS_CLOUD_CONFIG = Object.freeze({
  url: 'https://你的项目.supabase.co',
  anonKey: '公开 anon key',
  coupleBucket: 'ours-couple-media',
  vapidPublicKey: 'Web Push VAPID 公钥'
});
```

5. 在「我们 → 双人空间」用账号 A 点「创建空间并同步」。用另一部手机扫码，登录账号 B，点「确认加入并同步」。需要邮件验证时，验证后回到原扫码页登录。已配对的用户直接登录，在新设备上确认开启同步。
6. 核对双方的昵称。B 点菜后，在 A 的「吃饭」确认菜名和备注，试用「我来做」和「可以开饭了」。再交换一次做饭人，确认分工只影响这一餐。核对两端的「已配对」和各自最近同步时间。

### 升级已有空间

已启用活动通知的旧数据库按顺序执行以下尚未应用的迁移。新安装使用最新版 `supabase/schema.sql`，已包含下列更改。

1. `supabase/migrations/202612170001_pair_status.sql` 增加双人配对状态。创建者沿用 `owner` 身份，加入者沿用 `member` 身份。成员查询独立于同步授权。成功完成记录和照片同步后，服务端才写入当前成员的 `last_sync_at`。旧客户端还没有上报时显示「尚未同步」。
2. `supabase/migrations/202612170002_sync_empty_next_meeting.sql` 允许「下次见面」留空。PostgREST 会将空日期参数解码成 SQL NULL，函数仅为这项记录将其还原成 JSON null，保留数据库非空约束。
3. `supabase/migrations/202612280001_daily_note_authors.sql` 限制心里话原文的编辑和撤回权限。它增加一张私有作者表和一个只处理留言的触发器，保留旧记录。旧留言在下次写入时按历史角色归属确认作者，无法确认的保留只读。前端发布前应先执行该迁移。

若先前因空日期中断，先在保存原图的设备打开「我们 → 双人空间 → 立即同步」，成功后再同步另一台设备。两台设备都完成前保留本机数据，避免卸载或清除站点存储。

在项目根目录执行 `npm ci` 和 `npx playwright install chromium`，再执行 `npm run test:pairing`。测试使用隔离浏览器、模拟登录接口和内存 PostgreSQL，实际解码二维码并运行邀请与同步函数。也可以通过 `CHROME_BIN` 指定已有的 Chromium。
7. 在 Supabase 检查 Storage Bucket 必须保持 private，且 SQL 中的所有 RLS 策略存在。
8. Web Push 还需要执行 `supabase/migrations/202610280001_activity_push.sql`、生成 VAPID、部署 `ours-push-dispatch` 并配置 Cron，详见 `docs/web-push.md`。

不要把 `service_role` key、数据库密码或私有管理令牌放进 `cloud-config.js`。公开 anon key 不能代替 RLS。

## 安全约束

- 未登录时不读取远程私人记录或照片。
- 前端不直接查询或写入 `couple_records` / `couple_photos` 表；记录读取与照片元数据登记通过带成员检查的 RPC 完成。
- Storage 路径首段必须等于 `couple_id`，并由 RLS 验证成员身份。
- 邀请码只在数据库中保存 SHA-256 哈希，不保存明文。
- 同步授权默认关闭；用户退出账号不会自动删除本地数据。
- 发生冲突时保留双方版本供选择，不自动丢弃本机创作内容。

## 发布前必须实测

以下项目需要真实 Supabase 和两个独立账号，当前 mock 测试不能替代：

- 第三方账号无法访问该双人空间
- 第 3 个账号无法接受邀请，邀请码不能复用
- 成员被移除后立即失去数据库和 Storage 权限
- 邮箱验证、会话过期和刷新
- 私有照片上传、签名 URL、文件类型及大小限制
- 两端同时编辑同一记录并正确处理冲突
- 离线新增 / 修改 / 删除后重连
- 完整导出、迁移回滚和账号删除
- Realtime 或轮询恢复；当前客户端以定时拉取为主
- 真实 iPhone Safari、Android Chrome 和已安装 PWA
- 真实 VAPID Web Push、Edge Function 派发和系统通知点击

## 已知未完成

- 当前没有“成员移除 / 主动退出双人空间 / 删除云端空间”的完整 UI。
- 当前没有建立 Supabase Realtime 订阅；系统通知使用活动事件、Edge Function Cron 和 Web Push，通知中心使用 45 秒轮询及页面重新可见时刷新。
- 没有端到端加密；服务端数据库管理员在理论上仍可读取明文记录。
- 未配置真实后端前，页面只展示配置引导，不提供虚假同步能力。

在这些门槛完成前，Cloud Mode 继续保持默认关闭。
