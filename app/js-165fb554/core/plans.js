// プラン（Lite／Standard／Premium）と、画面に出す機能の対応。
// 既定は Premium（すべての機能）。価格は未定のため、アプリ内には金額を出さない。
export const PLANS = [
  { id: 'lite', name: 'Lite', device: 'スマホだけ', target: 'まず試す小規模の事業所', points: ['話すだけの申し送り・受け取り', 'AI仕分けと職員の確定', '訪問・通所の記録と連絡文', '加算レポート・AIの信頼性'] },
  { id: 'standard', name: 'Standard', device: 'スマホ＋共用タブレット', target: '看多機・小多機・特養', points: ['Lite のすべて', '健康チェック（声・ボタン）', '介護ソフトへの書き出し'] },
  { id: 'premium', name: 'Premium', device: '＋Kebbi本体・rPPG', target: 'ロボットで差を出す施設', points: ['Standard のすべて', 'カメラでの脈拍推定（参考値）', '顔での確認（外部API接続時）'] },
];
const RANK = { lite: 0, standard: 1, premium: 2 };
const NEEDS = { health: 'standard', caresoft: 'standard', vitals: 'premium', face: 'premium' };

export const planOf = (id) => PLANS.find((p) => p.id === id) || PLANS[2];
/** その機能を出すか。対応表にない機能はどのプランでも使える。 */
export const planHas = (id, feature) => RANK[planOf(id).id] >= RANK[NEEDS[feature] || 'lite'];
export const planNeeded = (feature) => planOf(NEEDS[feature] || 'lite');
