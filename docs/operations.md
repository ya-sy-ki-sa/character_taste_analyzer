# 導入・運用

環境設定は [wrangler.jsonc](../wrangler.jsonc)、秘密値の項目は [.dev.vars.example](../.dev.vars.example) を正本にします。

## ローカル起動

Node.js 24.24.0以上の24系とnpmを使用します。nvmを利用する場合は、リポジトリ直下で `nvm install`、`nvm use` を実行してください。24.24.0はセキュリティリリースで、Undici 7.30.4を同梱します。[Node.jsのリリース情報](https://nodejs.org/en/blog/release/v24.24.0/)を参照してください。

```bash
npm ci
npm run types:generate
cp .dev.vars.example .dev.vars
# AUTH_PEPPERを十分に長いランダム値へ変更
npm run db:migrate:local
npm run dev
```

`http://localhost:5173`を開きます。リポジトリ内のローカル標準設定は`.dev.vars`のOpenAI／Cloudflare AI Gateway設定を使い、LLMは`gpt-6.1-sol`（effortは`low`）、Embeddingは`text-embedding-3-small`です。秘密値はbuild成果物から除外されます。

AI quotaを使わず全導線を確認する場合は次を使います。

```bash
npm run dev:offline
```

`offline`環境はLLMをReplay、EmbeddingをFakeへ明示的に切り替えます。通常の`.dev.vars`がある場合は、その外部Provider設定をofflineへ混ぜないよう、`AUTH_PEPPER`だけを入れた`.dev.vars.offline`を別途用意してください。Playwrightは専用portと毎回新しい一時D1を使い、専用の一時`.dev.vars.offline`を自動生成・削除します。既存serverや開発D1は再利用しません。通常起動時に失敗をFake成功へ置き換える暗黙fallbackはありません。

現行ローカルD1は`character-taste-lab-current-local`と専用local database IDを使います。migrationの正本は`database/migrations`です。

改修前との後方互換性は保証しません。DB定義は現行baselineと通常版／ダーク版のseedの3ファイルです。旧DB用の変換・コピー処理はありません。LLMジョブは `membership-v2` の割当と明示的な `effort`（モデル既定値はnull）が必要で、生成要求には `profileSnapshotId` が必須です。

## AI Provider

メンバーシップはベーシック／シルバー／ゴールド／プレミアムの4段階で、登録時と既存ユーザーはベーシックです。`LLM_TIER_ROUTES_JSON` にティア別の `{ provider, model }` と任意の `effort` を設定できます。初期値 `{}` は全ティアで共通モデルと推論量を継承します。共通の推論量は `LLM_REASONING_EFFORT`、fallback先は `LLM_FALLBACK_REASONING_EFFORT` で指定し、空欄ではモデルの既定値を使います。分析・生成ジョブに作成時のモデル・推論量を保存し、続行・再試行でも維持します。上位ティアの対象処理は自動fallbackせず、対象判定・Embedding・モデレーションは共通です。設定と用途一覧は[メンバーシップ実装](../worker/features/account/membership.ts) と [LLMルーティング](../worker/llm/routing.ts)を参照してください。

`LLM_PROVIDER`で次を明示選択します。

| 値 | 用途 |
|---|---|
| `workers_ai` | staging/productionのフォールバック、または明示選択したCloudflare運用 |
| `openai` | local/staging/productionのOpenAI Responses API。`store:false`とstrict JSON Schemaを使用 |
| `replay` | ローカルE2E／CIの再現可能な応答 |
| `fake` | 単体試験用の決定論的応答 |

local/staging/productionの既定LLMはすべて`gpt-6.1-sol`、推論量は`low`です。ティア別の上書きは既定で空のため、全ティアで共通モデルと推論量を使います。通常版・dark版の人物理解、嗜好分析、生成、検証に適用されます。staging/productionのフォールバックはWorkers AIの`@cf/openai/gpt-oss-120b`です。モデル設定はジョブ作成時に保存されるため、変更のデプロイ後に作成する新規ジョブから反映され、既存ジョブは作成時の設定を維持します。モデレーションとEmbeddingのモデル設定はLLMとは独立しています。

OpenAIとWorkers AIの外部呼出しは、すべてCloudflare AI Gatewayを経由します。OpenAIを使う場合は`.dev.vars`またはCloudflare Secretへ`OPENAI_API_KEY`、`AI_GATEWAY_ACCOUNT_ID`、`AI_GATEWAY_TOKEN`を設定します。Gateway IDは`AI_GATEWAY_GATEWAY_ID`で指定し、Wrangler構成の既定値は`default`です。`AI_GATEWAY_TOKEN`にはCloudflareの`AI Gateway Run`権限が必要です。

OpenAI Responses APIのFlex Processingは`OPENAI_FLEX_ENABLED=true`の場合だけ`service_tier: "flex"`を送信します。既定値は`false`で、未設定または`false`の場合は`service_tier`を送信せず、OpenAI側の`auto`動作を使用します。

画面から入力され、LLMへ渡る自由記述は、保存・ジョブ作成より前にモデレーションします。`MODERATION_PROVIDER=openai`はAI Gateway経由でOpenAI Moderation API（既定モデル`omni-moderation-latest`）を使い、拒否時は該当入力欄とカテゴリを画面へ返して処理を終了します。Providerは専用interfaceの実装で切り替え可能です。外部APIを呼ばないoffline環境だけは`MODERATION_PROVIDER=fake`を明示指定します。

「入力内容の事前チェックを完了できませんでした」が出る場合は、Workersログの`event: moderation_provider_error`を確認します。`requestId`でAPI応答と照合でき、`diagnostics.reason`は`missing_configuration`（`missingBindings`に不足する設定名）、`network_error`（接続失敗）、`timeout`、`http_error`（`status`に外部APIのHTTPステータス）、`invalid_response`（応答形式・件数の不一致）を区別します。入力本文・Secret値・外部APIの応答本文は記録しません。AI Gatewayに該当ログがなくても、設定不足や到達前の失敗などの可能性があるため、Workers側の診断を確認してください。Secret名の登録やreadinessの成功だけでは、Secret値の有効性や外部APIへの接続成功は確認できません。

ローカルの`.dev.vars`例:

```dotenv
OPENAI_API_KEY=...
OPENAI_FLEX_ENABLED=false
MODERATION_PROVIDER=openai
MODERATION_MODEL=omni-moderation-latest
AI_GATEWAY_ACCOUNT_ID=...
AI_GATEWAY_TOKEN=...
```

preview／productionでは対象環境へ同じ値をSecretとして登録します。

```bash
npx wrangler secret put OPENAI_API_KEY --env production
npx wrangler secret put AI_GATEWAY_ACCOUNT_ID --env production
npx wrangler secret put AI_GATEWAY_TOKEN --env production
```

Workers AIは`AI` bindingを使用しますが、各`env.AI.run()`へ同じGateway IDを渡すため、LLMとEmbeddingのログ・レート制限・利用量をAI Gatewayへ集約できます。Replay／Fakeは外部APIを呼ばないためGateway対象外です。

### 生成条件検査のJev MVP

`GENERATION_JEV_MODE`は通常版・dark版の生成キャラ条件検査だけに適用します。全環境の既定値は`off`で、このときJev設定も通信も不要です。`shadow`はJev判定・使用量・遅延・fallback理由を本文なしの構造化ログ（`generation_jev_validation`）へ記録し、採用結果は従来のLLM検査のままです。`guarded`は決定的検査に合格し、不確実性がなく、全条件の選択肢確率0.95以上かつconfidence 0.90以上、実在する人物設定Pointerが揃うときだけ検査LLMを省略します。それ以外、Jevの認証・通信・形式エラー時は従来のLLM検査へ戻します。生成・修復・案比較の回数とアプリのLLMルーティングは変更しません。

offline/E2Eは`JEV_PROVIDER=replay`を使い、Remote `AI` bindingを追加しません。ローカルで実Jevを使うときだけ`JEV_PROVIDER=typesafe`、Gateway IDとCloudflareアカウントID・トークンを設定します。JevのCloudflareモデルは実装内で`typesafe/jev`に固定しています。staging/productionは既存の`AI` bindingとGateway IDを使用します。秘密値を正本に書かないでください。確率閾値は暫定値で、実APIによる意味精度・LLMトークン削減・総費用の比較は未実施です。校正まで本番で`guarded`を有効にしないでください。

EmbeddingはLLMと独立した`EmbeddingProvider` Portを使います。local/productionのOpenAI `text-embedding-3-small`は1536次元、stagingのWorkers AI BGE-M3は1024次元です。OpenAI、Workers AI、Fakeの各Adapterをfactoryで切り替え、返却vectorの件数・順序・有限値・次元数を共通契約で検証します。

Providerのcapacity／429は`PROVIDER_CAPACITY_EXHAUSTED`、接続不能は`EXTERNAL_PROVIDER_UNAVAILABLE`としてJobへ保存します。retryable failureだけが、明示設定した`LLM_FALLBACK_PROVIDER`の対象です。

## Workersの型とTurnstile

[Wranglerの型生成](https://developers.cloudflare.com/workers/languages/typescript/)を `npm run typecheck` の先頭で行います。設定やWorkflowを変更してエディタに反映したい場合は `npm run types:generate` を実行します。`.wrangler/worker-configuration.d.ts` はGit管理外です。Secret、アプリ独自の選択肢、テスト用の最小インターフェースは [worker/types.ts](../worker/types.ts) で管理します。

Turnstileの公開キー `VITE_TURNSTILE_SITE_KEY` はViteのビルド環境、対応する `TURNSTILE_SECRET` はWorkerのSecretに登録します。各環境のウィジェット許可ドメインと `APP_ORIGIN` のホストを一致させます。[Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)の成功、ホスト名、操作名（登録は `signup`、ログインは `login`）を照合します。旧画面を開いたままの場合は公開後に再読み込みしてください。トークンは使い切りです。期限切れや送信失敗後は再取得し、読込に失敗した場合は「ボット確認を再試行」を使います。専用E2Eは公開キーを空にし、localのReplay／Fakeで外部通信を省略します。

## Cloudflareへ配置する前に

1. staging／production用D1・private R2 bucket・Workflowを作成し、`wrangler.jsonc`のplaceholderを差し替える。
2. `AUTH_PEPPER`、`OPENAI_API_KEY`、`TURNSTILE_SECRET`を`wrangler secret`で登録する。
3. 各環境の`APP_ORIGIN`を実際のHTTPS originへ設定する。
4. Cron、R2 retention、Workflow binding、readinessを確認する。
5. `npm run db:migrate:staging`、`npm run deploy:staging`で検証してからproductionへ進める。

DB資産の再配置ではDDL・属性ID・保存データを変更しません。既存環境への適用やデプロイは別作業です。`db:migrate:remote` はproductionへ適用するコマンドであり、ローカル検証には使用しません。

### ビルドと公開

[Cloudflare Viteプラグイン](https://developers.cloudflare.com/workers/vite-plugin/reference/cloudflare-environments/)ではビルド時に `CLOUDFLARE_ENV` で環境を選びます。各ビルドでローカル秘密ファイルを除去し、[公開前チェック](../scripts/check-deploy-config.mjs)で生成されたWorker名、環境、origin、互換日、D1、R2、Workflowと配信ファイルを確認します。stagingの `ENVIRONMENT` は `preview` です。

| 環境 | ビルド | 公開まで実行する場合 |
| --- | --- | --- |
| staging | `npm run build:staging` | `npm run deploy:staging` |
| production | `npm run build:production` | `npm run deploy:production` |

公開せずに確認する場合は、対象のビルド直後に `npx wrangler deploy --dry-run` を実行します。次のビルドで `.wrangler/deploy/config.json` の参照先が更新されます。通常の `npm run build` はローカル用です。

Workers Buildsの本番用設定はBuild commandを `npm run build:production`、Deploy commandを `npx wrangler deploy` に揃えます。ビルドしたWorkerと静的資産を一緒に公開するため、公開時の `--env production --config wrangler.jsonc` は外します。管理画面側の設定はGitとは別に管理されます。APIからの[トリガー更新](https://developers.cloudflare.com/api/builds/triggers/methods/edit/)には `Workers CI Write` 権限が必要です。変更後に対象ブランチが `main` のままで、上記2コマンドが保存されたことを確認します。

## エクスポートと実行監視

エクスポートは `POST /api/v1/account/exports` で作成し、同じリソースのID配下で状態を確認します。readyになったファイルだけを所有者認証付きでダウンロードします。スキーマは5.0です。作成済みの4.0ファイルは当時の形式のまま取得できます。ジョブ失敗は状態・安全なエラーコードを確認して再試行します。

`/api/v1/health/live` は生存確認、`/api/v1/health/ready` はDB・設定・Embeddingを含む準備状態を返します。Outbox配送とlease回復は実行入口から行い、重複配送が発生してもジョブのclaimで排他します。

ビルドは `.dev.vars` が成果物に残らないよう `scripts/remove-build-secrets.mjs` を実行します。秘密値検査とバンドル検査を通過した成果物を配置します。


## 人物理解の全体信頼度廃止（migration 005）

`005_retire_overall_confidence.sql` は既存の `overall_confidence` をNULL許容の `legacy_overall_confidence` へコピーして旧列を削除します。旧指標は履歴用であり、現在の情報量や正確性を示しません。新規スナップショットではNULLです。過去データの再分析・補正はしません。

この移行は旧アプリの書き込みと互換性がありません。通常の稼働中ローリング更新として適用しないでください。

1. 対象環境のバックアップを確保し、新規解析・再分析・確認編集・エクスポートを受け付ける書き込み経路を停止する。
2. 実行中のジョブ・Workflow・outbox処理の完了を確認して処理を停止する。旧コードの書き込みが再開しない状態にする。
3. migration 005を適用し、対応アプリを配置する。
4. 新規解析、レビュー取得、基本像・対象像、エクスポートの版と内容を確認して処理・受付を再開する。

旧アプリだけを戻すと削除済みの列へ書き込んで失敗します。復旧は対応するDBバックアップとアプリを組にして戻すか、対応アプリの修正版を適用します。remote DBへの適用とデプロイは別途実施する運用作業です。

レビューAPIの `understanding.confidence` と `baseUnderstanding.confidence` は削除され、`evidenceSummary` が必須になりました。任意の `informationQuality` がない記録は未評価です。dark版の情報量監査は未実装のため未評価になります。

アカウントエクスポート5.0は `understanding.snapshots[].legacy_overall_confidence` に旧値を保存し、`understanding.evidenceSummaries[]` にスナップショットIDと取得時の根拠集計を載せます。解析時点の情報量は既存の `source_assessment_json` 内に保持します。4.0で待機していたジョブを5.0で生成した場合、完了時の管理レコードも5.0になります。作成済みファイルは再生成しません。

## キャラクターの公開情報収集

通常版・dark版とも、日本語Wikipedia・英語Wikipedia・Wikidataを参照する。英語版は、照合済みの日本語記事またはWikidata検索結果の項目IDからenwikiのサイトリンクを取得し、英語記事のWikidata項目IDを再照合する。リンクがない場合は入力された名前と作品名で英語版を検索し、両方が一致する記事だけを採用する。日本語名から対応する項目を特定できない場合、英語記事を取得できないことがある。取得対象は冒頭6文・最大2,500文字で、登場人物一覧の個別節は抽出しない。

Wikimediaへの全リクエストは、共通のUser-Agentにアプリ名と[公開リポジトリのIssues](https://github.com/ya-sy-ki-sa/character_taste_analyzer/issues)を含める。別運営先へ移す場合は、[収集処理](../worker/features/analysis/research.ts)の連絡先も更新する。[Wikimedia User-Agent方針](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy)を参照。

API失敗は取得済みの他出典を残して制約として記録する。Fake／Replayでは外部通信しない。収集追加は次回の分析・再分析から適用され、既存結果を自動更新しない。

### Workers Tracesの導入判断（2026年12月）

現時点では既存のログと `requestId` を維持し、本番Tracesの有効化は保留します。D1・R2・外部APIのどこで待ち時間が発生したかを分けて調べる場合に有用です。一方、[自動収集属性](https://developers.cloudflare.com/workers/observability/traces/spans-and-attributes/)にはURL・クエリやSQLが含まれ得ます。[保持期間は7日](https://developers.cloudflare.com/workers/observability/traces/)で、2026年12月1日から取り込みと保存が[アカウント単位の課金対象](https://developers.cloudflare.com/observability/pricing/)です。実際の追加費用は通信量、span数・サイズ、契約枠に依存します。

1. 承認後、stagingだけで既存ログの設定を保ち、`observability.traces` に `{ "enabled": true, "head_sampling_rate": 0.01 }` を指定します。外部転送や独自属性の追加は行いません。
2. 合成データで登録・分析・エクスポートを実行し、記録された属性にユーザー入力・認証情報・個人識別情報が含まれないかを確認します。保存地域と閲覧権限も点検します。
3. 1週間で遅延原因の特定に役立った事例、取り込み量と保存量から見積もった月額を記録し、予算内で機密情報の混入がない場合に本番導入を再判断します。混入を検知したら直ちに試行を停止し、`traces.enabled` を `false` に戻して再配置します。
