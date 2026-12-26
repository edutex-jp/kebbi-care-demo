# 素材の出典

## 写真・動画
| ファイル | 出典 | 備考 |
|---|---|---|
| assets/img/kebbi-poc.jpg | 丸文様向け提案書（2026年12月）表紙の実写 | PoCで使用したKebbi。人物は写っていない |
| assets/img/kebbi-official.jpg | NUWA Robotics 公式宣材写真（kebbi-care リポジトリの assets/CREDITS.txt 記載の掲載元） | 権利者：NUWA Robotics |
| assets/img/kebbi-care.jpg / kebbi-guide.jpg | 実証協力先の提供画像（kebbi-care リポジトリの db-demo/assets） | ケア記録の本人写真ではない |
| assets/video/intro.mp4 | 上の4枚から作成した紹介動画（ゆっくり拡大・切り替え、13.6秒） | 音声なし |

## 音声
| ファイル | 内容 | 作り方 |
|---|---|---|
| assets/voice/announcer-kebbi/*.mp3 | Kebbiの定型案内、質問、相づち、呼びかけ | [Kebbi Studio](https://kebbi-studio-voice-demo.changyaokuang.chatgpt.site/)の自己紹介音源と、同音源を参照した[Qwen3-TTS](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-0.6B-Base-4bit)による合成音声。音量と前後の間を調整。2026年12月26日に、実証モードの案内と、名字の呼びかけ61件（fam_*）を [Qwen3-TTS-12Hz-0.6B-Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base) で追加し、音声認識で読みを照合。旧案内の2フォルダの tablet_intro と check_start にも同じ音声を配置 |
| assets/voice/announcer-female/*.mp3 | 旧版の女性案内・健康アンケートの質問・相づち | Geminiの日本語音声合成。固有名詞と数字の読みを指定し、間と音量を調整 |
| assets/voice/announcer-male/*.mp3 | 旧版の男性案内・健康アンケートの質問・相づち | [VOICEVOX Nemo](https://voicevox.hiroshiba.jp/nemo/)（男声2）。一部の読み・アクセント辞書、間、話速、音量を調整 |
| assets/voice/*.mp3（demo_ 以外） | 旧版の案内音声。新版の案内では未使用 | Style-Bert-VITS2 2.5.0 ＋ 学習済みモデル litagin/style_bert_vits2_jvnv の jvnv-F2-jp（JVNVコーパス、CC BY-SA 4.0） |
| assets/voice/demo_handoff_hidamari.mp3 | デモ用「夜勤職員の申し送り」（男性の声） | 2026年12月22日に作り直し。旧版の音声（jvnv-M1-jp）を参照した[Qwen3-TTS 0.6B Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base)による合成音声。実在の職員の声ではない |
| assets/voice/demo_handoff_sakura.mp3 | 同上（女性の声。記録者の「加藤 さくら」に合わせた） | 同日に作り直し。旧版の案内音声（jvnv-F2-jp）を参照した同モデルの合成音声 |

JVNV corpus: Detai Xin, Junfeng Jiang, Shinnosuke Takamichi, Yuki Saito, Akiko Aizawa, Hiroshi Saruwatari（CC BY-SA 4.0）。
旧版の音声調整では、既存の合成音声の話速、旧案内の声の高さ、帯域バランスと音量を調整しています。調整した音声にも元素材と同じ [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) を適用します。
本番では、エーアイ様の AITalk（施設の声・カスタムボイス）へ差し替える想定（ゲートウェイ /v1/tts）。

## イラスト・アバター
Kebbiのイラスト（assets/img/kebbi-guide.png。画面では、640pxに縮めた kebbi-guide.webp を使います）は、提供された kebbi3-official.png をもとに画像生成ツールで制作しました。js/ui/avatar.js と js/ui/illust.js で表示しています。

2026年12月22日の修正で、夜勤デモ2本の読み誤り（「8割」「5割」「下剤」「排尿」）を直しました。旧素材を参照しているため、上記 CC BY-SA 4.0 を引き続き適用します。あわせて Kebbi の案内10件（訪問、連絡文、加算レポート、介護ソフト、一覧表、AIの信頼性、下書き、健康チェックの終了、体験の開始）を、既存の Kebbi の音源を参照して追加しました。全83本を2種類の音声認識で書き起こし、台本と照合しています。

2026年12月の修正で、既存素材から女性の q_D4 の冒頭を補い、q_M5 の前後に余白を追加しました。男女の receive_intro は操作と一致しない一文を外しました。夜勤デモ2本の読みを同じ素材の音節で調整しています。夜勤デモの変更部分にも上記 CC BY-SA 4.0 を適用します。

紹介動画の表紙（assets/video/world-poster.webp）は、Edutex のYouTube動画「kebbi care 活用イメージ」（https://youtu.be/ZZ-jwRLr9oY）の一場面です。映像はAI生成によるイメージです。

顔の読み取り（実証モード）：vendor/face-api/ は [@vladmandic/face-api](https://github.com/vladmandic/face-api) 1.7.15（MIT）です。
