# テスト・品質評価

## 品質ゲート

`npm run verify` はformat、lint、Knip、Gitleaks、TypeScript、coverage付きテスト、生成契約、アーキテクチャ、ライセンス、build、秘密値検査、バンドル予算、E2Eを実行します。[CI](../.github/workflows/verify.yml)も同じコマンドを使用します。

### KnipとGitleaks

ローカルとGitHub Actionsの両方で実行します。Node.js 24と `npm ci` に加えて、Docker EngineとComposeが必要です。

- `npm run knip` は未使用ファイル・依存関係・export、未解決の参照などを検査します。[解析設定](../knip.json)にはViteで動的に読み込むモジュールと手動実行の評価スクリプトも登録しています。
- CIは `--no-suppressions` で既存の指摘も含めて検査します。`npm run knip:full` でも同じ全件検査を実行できます。未使用の候補は動的読み込みや外部からの参照を確認し、ファイル内だけで使う定義は `export` を外します。
- `npm run gitleaks` は[固定版のDockerイメージ](../compose.gitleaks.yaml)で、取得済みの全参照とHEADの履歴、ステージ済み差分、作業ツリーの順に検査します。各段階で検出またはエラーがあると停止します。作業ツリーは追跡ファイルとGitで無視されていない未追跡の通常ファイルが対象です。履歴を全件検査するには浅いクローンを避けてください。
- 検出値はログでマスクします。[検査設定](../.gitleaks.toml)では過去の評価レポート4件に含まれる既知のソースハッシュ行だけを例外にしています。既存の `npm run secret:scan` も併用します。

### ローカルのSonarQube

ローカルでは `npm run verify` の最後に `npm run sonar` を実行します。GitHub Actionsではこの解析をスキップします。Docker EngineとComposeが必要です。初回はイメージを取得し、[専用のPostgreSQLとCommunity Build](../compose.sonar.yaml)を起動します。[起動スクリプト](../scripts/sonar.mjs)が管理者の初期パスワード変更、プロジェクト作成、解析トークンの発行と終了時の失効を処理します。起動失敗、解析失敗、Quality Gate不合格は検証失敗になります。

- [ダッシュボード](http://127.0.0.1:19000/dashboard?id=character_taste_analyzer)にはユーザー名 `admin` と `~/.config/character_taste_analyzer/sonar.json` の `admin` の値でログインします。このファイルはDBの認証情報も含むため、共有・削除しないでください。
- `npm run verify` と `npm run sonar` は解析の成功・失敗にかかわらず専用サーバーとDBを停止します。解析履歴は残ります。ダッシュボードだけを確認するときは `npm run sonar:start` で起動し、閲覧後に `npm run sonar:stop` で停止します。手動起動中に解析した場合も解析終了時に停止します。
- [解析設定](../sonar-project.properties)で現行コード全体を対象にし、テストを区別して、生成物・archive・ローカル設定などを除外します。`npm run sonar` 単独では既存の `coverage/lcov.info` を使います。カバレッジを更新するには先に `npm run test:coverage` を実行します。測定範囲は[Vitest設定](../vitest.config.ts)に限定されます。
- Quality Gateの合格後も既存の指摘が残る場合があります。全件を確認するにはダッシュボードのIssuesでOverall Codeを選びます。

TypeScriptは `tsconfig.browser.json`（DOM）、`tsconfig.worker.json`（Workers）、`tsconfig.tools.json`（Node・テスト・E2E・開発設定）で検査します。VitestはbrowserプロジェクトのjsdomとserverプロジェクトのNodeを分けます。SQLite/D1補助は [tests/support/database.ts](../tests/support/database.ts) に集約し、すべて現行DDLとseedを適用して外部キーを有効にします。batchはロールバックと直列化を含む実装です。

重点検証は所有者・ドメイン分離、冪等性、重複配送、途中失敗、leaseと再試行、古い世代、一括更新のロールバック、レビュー根拠、生成の採用・評価です。HTTPの実レスポンスは共有スキーマで検証し、APIテストは通常版・dark版の両ルートを通します。

[生成の再開・競合テスト](../tests/generation-resilience.test.ts)は両ドメインで、1案だけの生成・検証、保存失敗後の再開、プロンプト版変更、類似性の再検査、実行権移動後のモデル完了と保存直前の競合、試行上限、最終batchのロールバックを検証します。Fakeで初回合格時のLLM呼出は生成と検証の2回です。保存失敗後に同じ検査済みの案を再利用できれば、追加のLLM呼出はありません。実Providerの時間・料金削減率を実測した値ではありません。

[文書取得テスト](../tests/provenance-document.test.ts)は最大3件の並列処理・入力順・失敗時の待ち合わせ・24 URL上限を検証します。[Providerテスト](../tests/providers-v2.test.ts)はJSON構文修復の成功・上限・実行記録と、未完了／安全性停止の修復除外を確認します。既存の[理解監査の部分修復](../tests/understanding-assessment-repair.test.ts)も維持します。

固定LLM応答を使う結合テストは、処理分岐と保存・伝達する項目が異なる代表ケースに絞ります。例文だけが異なるケースをすべて登録・分析・集計・生成へ通しても、意味理解の精度は検証できません。抽象化などの意味的な期待例は評価資料に置き、定数や固定応答をそのまま期待値にするだけの独立テストは増やしません。

Playwrightは毎回専用の一時D1と41737番ポートを使います。開発用D1と既存サーバーを再利用しません。Chromiumは主要導線、Firefox・mobileはsession smoke、WebKitはホスト依存ライブラリがある場合に実行します。CIでは3エンジンを `--with-deps` でインストールします。

ブラウザE2Eには登録・確認・生成・採用、再試行と二重送信、入力破棄、セッションと権限、キーボード操作と横はみ出しを残します。価値態度のグループ件数・空表示・詳細の有無と、出典ラベル・リンクは共通コンポーネントのVitestで確認します。HTTPだけを使うreadiness・Origin・リクエストサイズ境界・完全エクスポートは [e2e/api](../e2e/api) に置き、同じ専用環境の `api-integration` プロジェクトで実行します。`npm run test:e2e` と `npm run verify` は両方を実行します。

画面幅の組合せはレスポンシブ専用テストの両テーマ×1366px／320pxを基本とし、各機能の操作を3〜4幅で繰り返しません。成功時のスクリーンショットは自動比較に使っていないため保存せず、失敗時のスクリーンショットとtraceを残します。価値態度の開閉・更新後の開閉状態の保持は、実ブラウザで引き続き確認します。

## 生成資産と依存関係

- `assets:generate`: カタログ、ルート登録、共有Zod、プロンプトregistryから生成。
- `assets:check`: ファイルを書き換えず、生成結果と保存済み資産の一致を検査。
- `contracts`: 上記とDDL、JSON Schema、OpenAPIの登録一致を検査。
- `architecture:check`: 実行時の循環依存、逆向きの依存、実装からアーカイブ・テストへの参照、リポジトリ外のSQLを検査。
- `licenses:generate` / `licenses:check`: lockfileから配布対象ライセンスを生成・検査。

OpenAPI・JSON Schema・プロンプト情報の出力先は [contracts/generated](../contracts/generated)。検査に更新フラグを渡す方式は使用しません。

## 依存の脆弱性確認

[CI](../.github/workflows/verify.yml) はプルリクエストと main への push で、`npm ci` の直後に `npm audit --audit-level=high --include=dev` を実行します。開発依存も含めて監査し、High または Critical の指摘があると失敗します。Low と Moderate もログに表示されます。[Dependabot](../.github/dependabot.yml) は npm と GitHub Actions の更新を毎週確認します。

### 2026-12-12 の設定見直し

[文書取得テスト](../tests/provenance-document.test.ts) は開発依存に明記した安定版 Miniflare を使い、[wrangler.jsonc](../wrangler.jsonc) から `compatibility_date` を読み込みます。Vite プラグイン 1.72.2 が内部で使う Miniflare はベータ版です。両方の Miniflare が Sharp 0.35.5 を指定するようになったため、下記の一時的な上書きを削除しました。

[互換性日付の変更](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)を確認する際は、`npm ls workerd` で Wrangler と Vite プラグインの両方が使うランタイムの版を確認し、両方で検証できる日付を選びます。

### 2026-10-07 の更新記録

2026-10-07にnpmの監査と公開アドバイザリ、最新公開版を照合しました。更新前の `npm audit` は7件（高4・中3）、`npm audit --omit=dev` はHonoの1件で、更新後は両方0件です。件数は依存パッケージ単位で、同じ間接依存に由来する親パッケージの指摘も含みます。

| 更新対象 | 更新前 | 更新後 |
| --- | --- | --- |
| Hono | 4.13.5 | 4.13.13 |
| Cloudflare Vite plugin | 1.54.3 | 1.63.0 |
| Wrangler | 4.128.0 | 4.148.0 |
| Workers types（Wranglerのpeer要件） | 5.20260903.1 | 5.20261007.1 |
| jsdom | 30.0.1 | 30.1.2 |
| Node.js（同梱Undiciを含む） | 24.20.0 | 24.21.0 |

Honoの[JSX境界でのエスケープ不備](https://github.com/honojs/hono/security/advisories/GHSA-hxh3-vqpv-xpqv)、Undiciの[TLS検証オプション欠落](https://github.com/advisories/GHSA-w293-vg96-wgc3)などを修正版へ更新しました。Hono JSXのSSRは本アプリでは使用していません。Node.jsの同梱依存はnpmの監査対象外のため、[24.21.0のUndici 7.29.1への更新](https://nodejs.org/en/blog/release/v24.21.0)も確認しました。

当時のMiniflare `5.20261006.0-alpha` もSharp `0.35.4` を固定しているため、`package.json` の `overrides.miniflare.sharp` だけを[修正版0.35.5](https://github.com/lovell/sharp/security/advisories/GHSA-wq5f-xc86-pv6w)へ指定しました。`source-map-js` は[修正版1.2.2](https://github.com/advisories/GHSA-68fv-2mgg-jv7q)へ、既存の親パッケージの許容範囲内でlockfileを更新しました。npmのインストールスクリプトは、確認済みのesbuild `0.28.1` とworkerd `1.20261006.1` の版だけを `allowScripts` へ記録しました。

依存更新後は `npm ci` でlockfileからの再現、`npm audit` と `npm audit --omit=dev` で既知の指摘、ライセンス一覧と `npm run verify` で互換性を確認します。監査結果は確認時点の公開情報に限ります。

## 評価の実行と解釈

```bash
npm run eval:quality -- --output .artifacts/evaluations/run.json --provider fake --generate
npm run eval:quality -- --output .artifacts/evaluations/subset.json --limit 4
```

同名の出力は上書きしません。実プロバイダーを明示した場合だけ外部LLMを使用します。ケース数はfixtureから取得します。対象IDは `--only id1,id2`、比較は `--compare baseline.json` で指定できます。

現行レポートは [evaluation/report.ts](../evaluation/report.ts) のスキーマ2.0です。実際に取得したレビュー、候補、検証記録、モデル実行情報を検査します。分析ケースのerrorと、生成結果がgeneratedでない場合・候補が空の場合を失敗として扱い、CLIは終了コード1を返します。生成を要求したケースは生成結果または明示したスキップ理由が必要です。好みの根拠がないケースの生成スキップは成功した生成件数には入りません。

反応経路の一致率、根拠の帰属率は観測可能な指標です。測定対象がない場合はnull。意味的な正確性、不要な善化、主体性の混同は、この指標だけで合格と判定しません。ユーザー訂正率・採用率は実際のユーザー行動が必要なためnullです。Fake/Replayの通過は実モデルの精度を証明しません。

比較はスキーマ・fixture version・provider・modelとケースのID/順序を検査します。過去の1.0形式は読み替えません。[archive/evaluations](../archive/evaluations) の原本は当時の出力のまま保持します。現行出力と接続していなかった旧darkゲートも [履歴](../archive/tooling/check-dark-eval.mjs) として保管しています。

## バンドルと画面

Viteのmanifestと `build-dependencies.json` を使用して、実際の静的依存をたどります。ファイル名の正規表現でmain/graphを推測しません。初期読み込み、各遅延画面、グラフ、すべてのCSSのgzip合計を [check-bundle-budget.mjs](../scripts/check-bundle-budget.mjs) で検査します。初期読み込みへのサーバー・Zod・グラフエンジン混入も失敗にします。

UIを改修する際は、通常版・dark版を1440×1000、1366×768、390×844、320×720で比較します。モーダル、フォーカス復帰、Escape、入力エラー、長文、横はみ出し、モーション軽減を含めます。これはUI変更時の確認範囲であり、常設E2Eですべての画面と幅を総当たりする要件ではありません。過去の改修基準・結果は[改修検証記録](refactor-validation.md)を参照してください。

## 反応経路が未確定の明示的な好み

嗜好候補の `responseChannel: null` は「反応経路未確定」です。対象・理由が具体的なら既存の生成・監査2回で候補を保持し、確認後に属性・条件の集計へ含めます。経路不明による確信度の減額は行いません。曖昧な好意だけなら要約と質問に残します。経路だけの編集は `set_response_channel` を使い、引用・文脈・強度・確信度を引き継ぎます。無効根拠を有効化する操作ではありません。

リリース時は `004_nullable_preference_channel.sql` をアプリ更新より先に適用してください。既存レコードの自動再解析・過去評価の上書きは行いません。旧NOT NULLスキーマへのロールバックは、null候補が保存された後には適用できません。

[固定fixture](../tests/fixtures/explicit-preferences.json)の入力は `.artifacts/live-evaluation/20260905-personas-01/cases/{ID}/preference-before.json` から取得しました。A07・B05・C02・C10・D02、対照例A12・C05、曖昧例B03・C03・D03を含みます。`expectedAssertions` は改善後に保持すべき内容として人手で定義した期待値で、実モデルが返した出力ではありません。[パイプラインテスト](../tests/explicit-preference-pipeline.test.ts)の保存から生成briefまでの検証は、未確定経路と価値態度のB05、確定経路のA12、空結果のB03に絞ります。意味・条件の伝達は、正負のC11、監査後の要約のC12、辞書対応のC04、確定／未確定経路が混在するD09を両ドメインで確認します。残りの例も評価資料として保持します。B05の価値態度だけを、好みの抽出成功とは数えません。

実モデルの取りこぼし改善は、このテストだけでは実証しません。実APIで再評価する際は別出力先を使用し、候補件数に加えて、対象・引用・条件・否定と未確定経路の保持をfixtureの期待内容と照合してください。`preferenceAssertionCount`、`valueStanceAssertionCount`、`unresolvedResponseChannelCount` は生成時の品質情報であり、意味的な抽出正確性を表す指標ではありません。

## 嗜好属性の抽象化と分割

新規に抽出・監査する嗜好候補は、[属性命名プロンプト](../worker/llm/prompts/preference-attributes.ts)の共通ルールと該当版のルールに従います。嗜好プロンプトは `v3.11.0`、仮説提案は `v2.5.0` です。追加質問後の抽出・監査と、新規の仮説提案にも同じ命名方針を適用します。

各プロンプトは[処理仕様としての記述方針](prompt-specification.md)に従います。専門概念の導入による意味判断の改善は未実証です。ローカル検証では版・処理ごとの指示の分離、出力契約、モデル実行記録と生成物の整合を確認し、実LLM評価は明示的な依頼がある場合に限ります。

[判定境界と補完処理の改修計画](analysis-reliability-plan.md)では、抽出・監査への同じ反応定義の伝達と、根拠検証後に不足した人物像の1回補完を回帰検証します。LLMが支持ありと判定しても引用が原文にない場合、補完で回復する／しない場合、根拠検証中の失敗時の実行記録も対象です。価値態度の過剰追加や自己類似の取りこぼしについては、[対照例](preference-attribute-evaluation.md)を実LLMで再評価するまで改善率を確定しません。

版と処理目的による指示の分離は [prompt-composition.test.ts](../tests/prompt-composition.test.ts) で確認します。対象外の反応経路や出力項目が混入しないこと、仮説が未確認の好みを扱えること、生成・検査のPointer例が該当Schemaに存在することを検証します。既存のパイプラインテストでも、実際に渡す人物理解監査の指示とdark版への通常版指示の非混入を確認します。実LLMの意味理解を固定応答で採点するケースやE2Eは追加しません。

プロンプトと説明例自体にも特定作品の固有名を埋め込みません。例示には「人物A／人物B」「作品A」「道具A」などの識別子や一般的な役割名を用います。属性抽象化の評価例にも同じ規則を適用し、既存の実作品を使った評価データは維持します。

- 通常版・dark版とも、`rawLabel` に作品名、キャラクター名、作品固有の道具・装備・技などの固有名詞を含めません。複数人物に使える概念へ抽象化し、原文は `evidence`、必要な人物・場面・条件は `context` に保持します。
- 単位は別のキャラクターでも比較・集計できる最小の評価対象です。独立要素の分割、背景・条件・反応の分離を先に行い、関係・変化・落差そのものが評価対象の場合だけ「基本属性＋付与属性」を残します。「好戦的・嗜虐的・傲慢」は原則分割しますが、「傲慢な人物の従属化」は傲慢さ単独への好意へ広げません。否定、主客、条件、例外も保持します。
- 属性ごとに関係する条件・引用を選び、全場面や全条件を一括コピーしません。「銀髪が好き。ただし冷淡な人物に限る」は銀髪と条件に分け、冷淡さへの好意を補いません。条件によって正負が異なる場合は候補を分けます。根拠の十分さと粒度の適切さは別々に監査します。
- 反応の否定と対象への嫌悪を分けます。「真似したいわけではない」だけで模倣という苦手属性を作りません。人物の行動・ユーザーの経験・ユーザーの反応を分け、原文にない訪問先や行動主体を補いません。
- 同じ分析内で同じ評価対象を複数経路から扱う場合は名称と共通の成立条件を揃えます。異なる評価範囲を類似語だけで統合せず、経路・条件の意味ある違いは保持します。
- 通常版では、好みの根拠がある銀髪などの身体特徴、チャイナ服などの服装・装身具も単独抽出します。人物が持つだけの特徴を好みへ変換しません。
- dark版では一般的特徴を単独抽出せず、ダーク文脈との結びつきを必要とします。黒い制服自体への好みと、従属を示す意匠への好みを区別します。悪役が持つという理由だけで一般的特徴に「悪役的」を付けません。
- 意味と粒度が合う辞書キーだけを使います。対応がなければ `attributeStableKey=null` と一般化した属性名を保持し、銀髪を美しさ、本来の面影を自我の保持などへ押し込みません。辞書キー必須の仮説提案は対応する概念だけを扱います。

[実LLM評価例](preference-attribute-evaluation.md)に、単独属性、固有名の除去、分割例外、否定、dark版の一般的特徴の除外をまとめています。抽象化済みの固定応答を返して同じ文字列の保存を確認する専用テストは設けません。保存・引用・条件・プロフィールへの伝達は既存の結合テスト、仮説のバージョン記録は既存の仮説作成テストで確認します。

固定応答の通過は実モデルによる抽象化・固有名詞除去の成功を証明しません。実LLM評価は明示的に依頼された場合に実施し、原文の意味を保った分割、固有名詞の残留、辞書への過剰な対応づけ、dark文脈の保持を上記ケースと照合します。

既存DB、辞書seed、集計式、出力Schemaは変更しません。既存の分析結果・ユーザー確認済み候補を一括変換せず、追加分析で引き継ぐ確認済み候補も維持します。辞書外属性の表記揺れや共起の専用集計は今回追加していません。

## 人物理解の全体信頼度廃止（S03）

[旧指標の固定fixture](../tests/fixtures/legacy-understanding-confidence.json)は初回B15・B05・A04の人物像、出典評価、不明理由、全体値を抜粋したものです。[移行テスト](../tests/understanding-confidence-migration.test.ts)では参照検証用の属性・根拠を別途構成し、旧値の保持、API・Markdownからの全体値除去、未評価表示を確認します。過去の解析全体を再実行するテストではありません。

[根拠集計テスト](../tests/understanding-evidence.test.ts)と[パイプラインテスト](../tests/understanding-evidence-pipeline.test.ts)で、検証状態別の件数、手動修正、カスタム基本像と対象像の分離、S02の固定ケース、エクスポート5.0と旧ファイルの互換性を検証します。固定Providerは保存・伝達・表示の検証に使い、人物理解や引用の意味的な支持範囲の改善効果を実モデルで確認したものとは扱いません。

## 対象・根拠の意味監査

通常版の理解・好み監査は、各候補の対象・所有・否定範囲と各根拠の意味的な支持を内部契約で返します。原文照合と意味判定は独立です。`verified_quote` は原文照合だけを示し、意味的な正しさを保証しません。非支持の引用は採用根拠から除外し、無効な参照をモデル知識へ読み替えません。独立したモデル知識だけが残る人物理解は `model_knowledge`、確信度上限0.45になります。モデル知識から好みを新規に作りません。

根拠集合の `evidenceSetAssessment` が主張全体を支持する場合、個別には `partial` の引用も、指定された根拠をすべて照合できたときに限り採用できます。嗜好では集合の全根拠がユーザー入力である必要があります。重複・範囲外の参照や非支持の引用を含む集合は不採用です。集合が不十分という判定を単独引用やモデル知識で迂回せず、推測を含む集合を明示へ格上げしません。旧監査形式（集合判定なし）は従来の個別 `supported` 判定で扱います。保存済みデータの書き換えは行いません。

嗜好の `strength` は表明された好意・苦手の強さ、`confidence` は対象・極性・条件を含む解釈の確かさです。[採点プロンプト](../worker/llm/prompts/preference.ts)に目安を定義し、文章量や引用数、他キャラクターでの頻度から強さを補いません。反応経路だけ未確定でも確信度を下げません。集計式は変更せず、新規分析・再分析から適用します。

監査記録と正規化理由は人物理解の `source_assessment_json`、好み分析の `quality_context_json` 内の `semanticAudit` に保存します。これらの監査記録を後続の好み分析へ再投入しません。手動訂正時に過去の監査を更新せず、新規分析・再分析から適用します。理解監査の参照だけが不正なら、既存の1回の形式修復を監査項目限定の修復に使います。

`semantic-integrity`、`semantic-integrity-pipeline`、`understanding-assessment-repair` のテストは固定応答による契約・判定・保存・集計の検証です。LLMが原文の意味を正しく判定することを証明するテストではありません。実測は固定した重点例・対照例を使い、対象・否定の誤り、意味的支持、明示要素の取りこぼしを根拠付きで確認します。
