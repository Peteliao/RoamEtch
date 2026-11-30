export type PromoCampaignCopy = {
  label: string;
  headline1: string;
  headline2: string;
  sub1: string;
  feature1: string;
  feature2: string;
  feature3: string;
};

export type PromoCampaignLanguage = 'zh' | 'zhTW' | 'ja' | 'ko' | 'es' | 'en';

export type PromoCampaign = {
  id: string;
  visual: string;
  hashtags: string;
  copy: Record<PromoCampaignLanguage, PromoCampaignCopy>;
};

export const PROMO_CAMPAIGNS: PromoCampaign[] = [
  {
    id: 'local-recording', visual: 'privacy', hashtags: '#本地记录 #轨迹记录 #数据归己',
    copy: {
      zh: { label: '本地记录', headline1: '轨迹留在本机', headline2: '旅程由你掌控', sub1: '无需账号，行程、照片与节点默认保存在当前设备。', feature1: '无需账号', feature2: '本机存储', feature3: '通用格式导出' },
      zhTW: { label: '本機記錄', headline1: '軌跡留在本機', headline2: '旅程由你掌控', sub1: '免帳號，行程、照片與節點預設儲存在目前裝置。', feature1: '免帳號', feature2: '本機儲存', feature3: '通用格式匯出' },
      ja: { label: 'ローカル記録', headline1: '軌跡は端末に', headline2: '旅は自分で管理', sub1: 'アカウント不要。行程、写真、ノードは端末内に保存されます。', feature1: 'アカウント不要', feature2: '端末内保存', feature3: '標準形式で出力' },
      ko: { label: '로컬 기록', headline1: '경로는 기기에', headline2: '여행은 내가 관리', sub1: '계정 없이 기록하며 여행, 사진, 노드는 기본적으로 기기에 저장됩니다.', feature1: '계정 불필요', feature2: '기기 저장', feature3: '표준 형식 내보내기' },
      es: { label: 'Registro local', headline1: 'Tus rutas en tu dispositivo', headline2: 'tu viaje, tus reglas', sub1: 'Sin cuenta: viajes, fotos y puntos se guardan en el dispositivo por defecto.', feature1: 'Sin cuenta', feature2: 'Almacenamiento local', feature3: 'Exportación abierta' },
      en: { label: 'Local recording', headline1: 'Your tracks stay local', headline2: 'your journey stays yours', sub1: 'No account: trips, photos and waypoints are stored on your device by default.', feature1: 'No account', feature2: 'On-device storage', feature3: 'Open export formats' }
    }
  },
  {
    id: 'gps-cleanup', visual: 'repair', hashtags: '#GPS修复 #轨迹清理 #数据质量',
    copy: {
      zh: { label: 'GPS 清理', headline1: '异常点先看清', headline2: '再决定怎么修', sub1: '按类型预览漂移、跳点与重复点，修复前保留快照，随时可恢复。', feature1: '异常分类', feature2: '修复前快照', feature3: '原轨迹恢复' },
      zhTW: { label: 'GPS 清理', headline1: '異常點先看清', headline2: '再決定怎麼修', sub1: '依類型預覽漂移、跳點與重複點，修復前保留快照，隨時可還原。', feature1: '異常分類', feature2: '修復前快照', feature3: '原軌跡還原' },
      ja: { label: 'GPS クリーニング', headline1: '異常を確認して', headline2: '自分で修復を選ぶ', sub1: '漂移・ジャンプ・重複を種類別に確認。修復前のスナップショットから元に戻せます。', feature1: '異常を分類', feature2: '修復前スナップショット', feature3: '元軌跡に復元' },
      ko: { label: 'GPS 정리', headline1: '이상 점을 확인하고', headline2: '내 방식으로 복구', sub1: '드리프트, 급격한 이동, 중복 점을 유형별로 미리 보고 복구 전 스냅샷으로 되돌릴 수 있습니다.', feature1: '이상 유형 분류', feature2: '복구 전 스냅샷', feature3: '원래 경로 복원' },
      es: { label: 'Limpieza GPS', headline1: 'Revisa los puntos anómalos', headline2: 'antes de corregirlos', sub1: 'Previsualiza derivas, saltos y duplicados por tipo; conserva una instantánea para restaurar.', feature1: 'Anomalías por tipo', feature2: 'Instantánea previa', feature3: 'Restaurar original' },
      en: { label: 'GPS cleanup', headline1: 'Review anomalous points', headline2: 'before you repair', sub1: 'Preview drift, jumps and duplicates by type, with a pre-clean snapshot for restore.', feature1: 'Typed anomalies', feature2: 'Pre-clean snapshot', feature3: 'Restore original' }
    }
  },
  {
    id: 'distance-splits', visual: 'athlete', hashtags: '#分段配速 #轨迹分析 #运动复盘',
    copy: {
      zh: { label: '固定距离分段', headline1: '每一公里', headline2: '都有清楚节奏', sub1: '按 500 米、1、2、5 公里自动分段，边界精确插值，地图与图表联动。', feature1: '四档距离', feature2: '后台计算', feature3: '地图图表联动' },
      zhTW: { label: '固定距離分段', headline1: '每一公里', headline2: '都有清楚節奏', sub1: '依 500 公尺、1、2、5 公里自動分段，邊界精確內插，地圖與圖表連動。', feature1: '四種距離', feature2: '背景計算', feature3: '地圖圖表連動' },
      ja: { label: '距離スプリット', headline1: '1 km ごとの変化', headline2: 'はっきり見える', sub1: '500 m・1・2・5 km で自動分割。境界を補間し、地図とグラフを連動させます。', feature1: '4 つの距離', feature2: 'バックグラウンド計算', feature3: '地図とグラフ連動' },
      ko: { label: '거리 구간', headline1: '매 킬로미터의', headline2: '리듬이 선명하게', sub1: '500m, 1, 2, 5km로 자동 분할하고 경계를 보간해 지도와 차트를 연결합니다.', feature1: '4가지 거리', feature2: '백그라운드 계산', feature3: '지도·차트 연동' },
      es: { label: 'Tramos por distancia', headline1: 'Cada kilómetro', headline2: 'con un ritmo claro', sub1: 'Divide en 500 m, 1, 2 o 5 km, interpola los límites y enlaza mapa y gráficos.', feature1: 'Cuatro distancias', feature2: 'Cálculo en segundo plano', feature3: 'Mapa y gráfico unidos' },
      en: { label: 'Distance splits', headline1: 'Every kilometre', headline2: 'with a clearer rhythm', sub1: 'Split at 500 m, 1, 2 or 5 km with interpolated boundaries and linked map/chart highlighting.', feature1: 'Four distances', feature2: 'Background compute', feature3: 'Linked map and chart' }
    }
  },
  {
    id: 'advanced-filters', visual: 'filter', hashtags: '#行程筛选 #轨迹库 #数据整理',
    copy: {
      zh: { label: '高级筛选', headline1: '行程再多', headline2: '也能快速找到', sub1: '按日期、距离、爬升、照片、地点与国家组合筛选，不必加载全部照片。', feature1: '组合条件', feature2: '索引读取', feature3: '可取消查询' },
      zhTW: { label: '進階篩選', headline1: '行程再多', headline2: '也能快速找到', sub1: '依日期、距離、爬升、照片、地點與國家組合篩選，不必載入全部照片。', feature1: '組合條件', feature2: '索引讀取', feature3: '可取消查詢' },
      ja: { label: '詳細フィルター', headline1: '行程が増えても', headline2: '目的の記録が見つかる', sub1: '日付・距離・獲得標高・写真・場所・国を組み合わせ、写真全体は読み込みません。', feature1: '複合条件', feature2: 'インデックス検索', feature3: '検索をキャンセル可能' },
      ko: { label: '고급 필터', headline1: '기록이 많아도', headline2: '필요한 여행을 빠르게', sub1: '날짜, 거리, 상승고도, 사진, 장소, 국가를 조합해 찾고 사진 전체를 불러오지 않습니다.', feature1: '조합 필터', feature2: '인덱스 조회', feature3: '검색 취소 가능' },
      es: { label: 'Filtros avanzados', headline1: 'Aunque tengas muchos viajes', headline2: 'encuentra el que buscas', sub1: 'Combina fecha, distancia, ascenso, fotos, lugar y país sin cargar todas las fotos.', feature1: 'Filtros combinados', feature2: 'Lectura por índice', feature3: 'Consulta cancelable' },
      en: { label: 'Advanced filters', headline1: 'Find the right trip', headline2: 'even in a large library', sub1: 'Combine date, distance, ascent, photos, place and country without loading every photo blob.', feature1: 'Combined filters', feature2: 'Indexed reads', feature3: 'Cancelable queries' }
    }
  },
  {
    id: 'track-comparison', visual: 'compare', hashtags: '#轨迹对比 #路线分析 #GPS质量',
    copy: {
      zh: { label: '双轨迹对比', headline1: '两条路线', headline2: '差在哪里看得见', sub1: '自动识别正反向，比较平均与 P95 偏差、覆盖率、距离比和 GPS 质量。', feature1: '正反向识别', feature2: 'P95 偏差', feature3: '高偏差点定位' },
      zhTW: { label: '雙軌跡對比', headline1: '兩條路線', headline2: '差異在哪裡看得見', sub1: '自動辨識正反向，比較平均與 P95 偏差、覆蓋率、距離比與 GPS 品質。', feature1: '正反向辨識', feature2: 'P95 偏差', feature3: '高偏差點定位' },
      ja: { label: '軌跡比較', headline1: '2 つのルート', headline2: '違いを明確に', sub1: '順逆方向を判別し、平均・P95 偏差、カバー率、距離比、GPS 品質を比較します。', feature1: '順逆方向の判別', feature2: 'P95 偏差', feature3: '最大偏差を表示' },
      ko: { label: '경로 비교', headline1: '두 경로의 차이를', headline2: '한눈에 확인', sub1: '정방향과 역방향을 인식하고 평균·P95 편차, 커버리지, 거리 비, GPS 품질을 비교합니다.', feature1: '방향 인식', feature2: 'P95 편차', feature3: '최대 편차 위치' },
      es: { label: 'Comparación de rutas', headline1: 'Dos rutas', headline2: 'con sus diferencias claras', sub1: 'Detecta sentido directo e inverso y compara desviación media/P95, cobertura y calidad GPS.', feature1: 'Detección de sentido', feature2: 'Desviación P95', feature3: 'Ubicar peor desviación' },
      en: { label: 'Track comparison', headline1: 'See exactly where', headline2: 'two routes differ', sub1: 'Detect forward/reverse alignment and compare mean/P95 deviation, coverage and GPS quality.', feature1: 'Direction matching', feature2: 'P95 deviation', feature3: 'Worst-point location' }
    }
  },
  {
    id: 'multi-track-map', visual: 'layers', hashtags: '#多轨迹地图 #坡度着色 #轨迹图层',
    copy: {
      zh: { label: '多轨迹地图', headline1: '多条路线', headline2: '叠成一张地图', sub1: '按需加载轨迹，独立控制显隐、颜色、透明度与坡度着色，一键全览。', feature1: '按需加载', feature2: '图层控制', feature3: '坡度着色' },
      zhTW: { label: '多軌跡地圖', headline1: '多條路線', headline2: '疊成一張地圖', sub1: '依需求載入軌跡，分別控制顯示、顏色、透明度與坡度著色，一鍵全覽。', feature1: '依需求載入', feature2: '圖層控制', feature3: '坡度著色' },
      ja: { label: '複数軌跡マップ', headline1: '複数のルートを', headline2: '1 枚の地図に重ねる', sub1: '軌跡を必要時に読み込み、表示・色・不透明度・勾配配色を個別に調整できます。', feature1: '必要時に読み込み', feature2: 'レイヤー操作', feature3: '勾配で配色' },
      ko: { label: '다중 경로 지도', headline1: '여러 경로를', headline2: '한 지도에 겹쳐 보기', sub1: '경로를 필요할 때 불러오고 표시, 색상, 불투명도, 경사 색상을 각각 조절합니다.', feature1: '필요 시 로딩', feature2: '레이어 제어', feature3: '경사 색상' },
      es: { label: 'Mapa multitrayecto', headline1: 'Varias rutas', headline2: 'en un solo mapa', sub1: 'Carga rutas bajo demanda y controla visibilidad, color, opacidad y color por pendiente.', feature1: 'Carga bajo demanda', feature2: 'Control de capas', feature3: 'Color por pendiente' },
      en: { label: 'Multi-track map', headline1: 'Layer multiple routes', headline2: 'on one clear map', sub1: 'Load tracks on demand and control visibility, color, opacity and measured-slope coloring.', feature1: 'On-demand loading', feature2: 'Layer controls', feature3: 'Slope coloring' }
    }
  },
  {
    id: 'annual-report', visual: 'yearly', hashtags: '#年度足迹 #年度报告 #运动统计',
    copy: {
      zh: { label: '年度报告', headline1: '一年的努力', headline2: '变成看得见的进步', sub1: '月度距离、活动占比、活跃天数、连续纪录与个人纪录自动汇总。', feature1: '12 个月统计', feature2: '连续纪录', feature3: '个人纪录榜' },
      zhTW: { label: '年度報告', headline1: '一年的努力', headline2: '變成看得見的進步', sub1: '月度距離、活動占比、活躍天數、連續紀錄與個人紀錄自動彙總。', feature1: '12 個月統計', feature2: '連續紀錄', feature3: '個人紀錄榜' },
      ja: { label: '年間レポート', headline1: '1 年の努力を', headline2: '成長として見える化', sub1: '月別距離、活動割合、活動日数、連続記録、自己ベストを自動集計します。', feature1: '12 か月集計', feature2: '連続記録', feature3: '自己ベスト一覧' },
      ko: { label: '연간 보고서', headline1: '1년의 노력을', headline2: '보이는 성장으로', sub1: '월별 거리, 활동 비중, 활동일, 연속 기록, 개인 최고 기록을 자동으로汇总합니다.', feature1: '12개월 통계', feature2: '연속 기록', feature3: '개인 최고 기록' },
      es: { label: 'Informe anual', headline1: 'Un año de esfuerzo', headline2: 'convertido en progreso', sub1: 'Resume distancia mensual, actividades, días activos, rachas y récords personales.', feature1: 'Resumen de 12 meses', feature2: 'Rachas activas', feature3: 'Récords personales' },
      en: { label: 'Annual report', headline1: 'Turn a year of effort', headline2: 'into visible progress', sub1: 'Automatically summarize monthly distance, activity share, active days, streaks and personal records.', feature1: '12-month summary', feature2: 'Active streaks', feature3: 'Personal records' }
    }
  },
  {
    id: 'trip-story', visual: 'story', hashtags: '#行程故事 #旅行手账 #照片节点',
    copy: {
      zh: { label: '行程 Story', headline1: '一段旅程', headline2: '可以按天慢慢讲', sub1: '按本地日期分章，整理封面、介绍、每日指标、节点、笔记与照片。', feature1: '按天分章', feature2: '每日指标', feature3: 'EXIF 照片匹配' },
      zhTW: { label: '行程 Story', headline1: '一段旅程', headline2: '可以按天慢慢講', sub1: '依本地日期分章，整理封面、介紹、每日指標、節點、筆記與照片。', feature1: '按天分章', feature2: '每日指標', feature3: 'EXIF 照片配對' },
      ja: { label: '旅行ストーリー', headline1: '1 つの旅を', headline2: '日ごとにじっくり語る', sub1: '現地日付で章を分け、表紙・紹介・毎日の指標・ノード・メモ・写真を整理します。', feature1: '日別チャプター', feature2: '毎日の指標', feature3: 'EXIF 写真マッチング' },
      ko: { label: '여행 스토리', headline1: '한 여행을', headline2: '하루씩 천천히 이야기', sub1: '현지 날짜별로 장을 나누고 표지, 소개, 일별 지표, 노드, 메모, 사진을 정리합니다.', feature1: '일별 챕터', feature2: '일별 지표', feature3: 'EXIF 사진 매칭' },
      es: { label: 'Historia del viaje', headline1: 'Un viaje', headline2: 'contado día a día', sub1: 'Organiza capítulos por fecha local con portada, introducción, métricas, notas y fotos.', feature1: 'Capítulos diarios', feature2: 'Métricas diarias', feature3: 'Fotos por EXIF' },
      en: { label: 'Trip Story', headline1: 'Tell a journey', headline2: 'one day at a time', sub1: 'Group trips into local-day chapters with covers, introductions, daily metrics, notes and photos.', feature1: 'Daily chapters', feature2: 'Daily metrics', feature3: 'EXIF photo matching' }
    }
  },
  {
    id: 'live-weather', visual: 'weather', hashtags: '#实时天气 #行程天气 #天气预报',
    copy: {
      zh: { label: '实时天气', headline1: '出发之前', headline2: '先看懂天气', sub1: '自动测速选择天气源，顶栏显示实况与短临预报，行程中保存天气快照。', feature1: '自动选源', feature2: '本地缓存', feature3: '行程天气快照' },
      zhTW: { label: '即時天氣', headline1: '出發之前', headline2: '先看懂天氣', sub1: '自動測速選擇天氣源，頂欄顯示實況與短臨預報，行程中保存天氣快照。', feature1: '自動選源', feature2: '本機快取', feature3: '行程天氣快照' },
      ja: { label: 'ライブ天気', headline1: '出発前に', headline2: '天気を読み解く', sub1: '応答速度で観測所を選び、現在の天気と短期予報を表示。旅行の天気も保存します。', feature1: '自動ソース選択', feature2: 'ローカルキャッシュ', feature3: '旅行の天気を保存' },
      ko: { label: '실시간 날씨', headline1: '출발 전에', headline2: '날씨를 먼저 확인', sub1: '응답 속도로 날씨 소스를 선택하고 현재 날씨와 단기 예보를 보여주며 여행 날씨를 저장합니다.', feature1: '자동 소스 선택', feature2: '로컬 캐시', feature3: '여행 날씨 스냅샷' },
      es: { label: 'Tiempo en directo', headline1: 'Antes de salir', headline2: 'entiende el tiempo', sub1: 'Elige la fuente más rápida, muestra el tiempo actual y guarda snapshots del viaje.', feature1: 'Selección automática', feature2: 'Caché local', feature3: 'Tiempo del viaje' },
      en: { label: 'Live weather', headline1: 'Read the weather', headline2: 'before you head out', sub1: 'Pick the fastest provider, show current and nowcast conditions, and save trip weather snapshots.', feature1: 'Automatic provider', feature2: 'Local cache', feature3: 'Trip weather snapshots' }
    }
  },
  {
    id: 'travel-book', visual: 'loved', hashtags: '#旅行手账 #可打印 #单文件导出',
    copy: {
      zh: { label: '旅行手账', headline1: '把旅程', headline2: '装订成一本书', sub1: '封面、目录、每日章节、路线草图、照片与天气说明，导出为可打印单文件。', feature1: '可打印', feature2: '隐私预处理', feature3: '单文件输出' },
      zhTW: { label: '旅行手帳', headline1: '把旅程', headline2: '裝訂成一本書', sub1: '封面、目錄、每日章節、路線草圖、照片與天氣說明，匯出為可列印單一檔案。', feature1: '可列印', feature2: '隱私預處理', feature3: '單一檔案輸出' },
      ja: { label: '旅行ブック', headline1: '旅を', headline2: '1 冊の本にまとめる', sub1: '表紙・目次・日別章・ルート sketch・写真・天気メモを印刷可能な単一ファイルに出力します。', feature1: '印刷可能', feature2: 'プライバシー処理', feature3: '単一ファイル' },
      ko: { label: '여행 북', headline1: '여행을', headline2: '한 권의 책으로', sub1: '표지, 목차, 일별 장, 경로 스케치, 사진, 날씨 설명을 인쇄 가능한 단일 파일로 출력합니다.', feature1: '인쇄 가능', feature2: '개인정보 사전 처리', feature3: '단일 파일' },
      es: { label: 'Libro de viaje', headline1: 'Convierte el viaje', headline2: 'en un libro', sub1: 'Exporta portada, índice, capítulos diarios, rutas, fotos y notas del tiempo en un archivo imprimible.', feature1: 'Imprimible', feature2: 'Privacidad aplicada', feature3: 'Archivo único' },
      en: { label: 'Travel book', headline1: 'Bind the journey', headline2: 'into a printable book', sub1: 'Export a cover, contents, daily chapters, route sketches, photos and weather notes in one file.', feature1: 'Printable', feature2: 'Privacy pre-applied', feature3: 'Single-file output' }
    }
  },
  {
    id: 'share-editor', visual: 'creator', hashtags: '#分享编辑器 #轨迹海报 #视频模板',
    copy: {
      zh: { label: '分享编辑器', headline1: '同一段轨迹', headline2: '换一种表达方式', sub1: '海报与视频共用主题、布局、字体、地图比例、轨迹颜色和统计卡片。', feature1: '实时预览', feature2: '一键重置', feature3: '跨输出一致' },
      zhTW: { label: '分享編輯器', headline1: '同一段軌跡', headline2: '換一種表達方式', sub1: '海報與影片共用主題、版面、字型、地圖比例、軌跡顏色與統計卡片。', feature1: '即時預覽', feature2: '一鍵重設', feature3: '輸出風格一致' },
      ja: { label: '共有エディター', headline1: '同じ軌跡を', headline2: '新しい表現に', sub1: 'ポスターと動画でテーマ、レイアウト、フォント、地図比率、軌跡色、統計カードを共有します。', feature1: 'ライブプレビュー', feature2: 'ワンクリック reset', feature3: '出力を統一' },
      ko: { label: '공유 편집기', headline1: '같은 경로를', headline2: '새로운 방식으로 표현', sub1: '포스터와 영상이 테마, 레이아웃, 글꼴, 지도 비율, 경로 색상, 통계 카드를 공유합니다.', feature1: '실시간 미리보기', feature2: '원클릭 초기화', feature3: '출력 일관성' },
      es: { label: 'Editor de compartir', headline1: 'La misma ruta', headline2: 'otra forma de expresarla', sub1: 'Pósteres y vídeos comparten tema, diseño, fuentes, proporción, color y tarjetas de datos.', feature1: 'Vista previa en vivo', feature2: 'Restablecer', feature3: 'Estilo coherente' },
      en: { label: 'Share editor', headline1: 'One route', headline2: 'more than one expression', sub1: 'Posters and videos share themes, layouts, fonts, map ratio, track color and stat cards.', feature1: 'Live preview', feature2: 'One-tap reset', feature3: 'Consistent output' }
    }
  },
  {
    id: 'smart-video', visual: 'creator', hashtags: '#智能视频 #轨迹视频 #照片插入',
    copy: {
      zh: { label: '智能视频', headline1: '路线自己会走', headline2: '故事有自己的节奏', sub1: '自动推进、跟随、航拍与固定全景，配合节点阅读、照片停留和终点驻留。', feature1: '四种镜头', feature2: '照片插入', feature3: '可取消渲染' },
      zhTW: { label: '智慧影片', headline1: '路線自己會走', headline2: '故事有自己的節奏', sub1: '自動推進、跟隨、航拍與固定全景，配合節點閱讀、照片停留與終點駐留。', feature1: '四種鏡頭', feature2: '照片插入', feature3: '可取消算繪' },
      ja: { label: 'スマート動画', headline1: 'ルートが自然に進み', headline2: '物語にリズムが生まれる', sub1: '自動推進・追従・空撮・固定全景に、ノード表示、写真停留、终点の余韻を組み合わせます。', feature1: '4 つのカメラ', feature2: '写真カットイン', feature3: 'レンダリングを中止可能' },
      ko: { label: '스마트 영상', headline1: '경로가 자연스럽게', headline2: '이야기에 리듬을 더하다', sub1: '자동 전진, 추적, 항공, 고정 전경에 노드 표시, 사진停留, 종점 여운을 더합니다.', feature1: '4가지 카메라', feature2: '사진 컷인', feature3: '렌더링 취소 가능' },
      es: { label: 'Vídeo inteligente', headline1: 'La ruta avanza sola', headline2: 'la historia toma ritmo', sub1: 'Combina avance, seguimiento, vista aérea y panorámica fija con fotos y pausas en los puntos.', feature1: 'Cuatro cámaras', feature2: 'Fotos integradas', feature3: 'Render cancelable' },
      en: { label: 'Smart video', headline1: 'Let the route move', headline2: 'with its own rhythm', sub1: 'Combine push-in, follow, aerial and fixed cameras with waypoint reads, photo holds and an endpoint dwell.', feature1: 'Four camera paths', feature2: 'Photo cut-ins', feature3: 'Cancelable rendering' }
    }
  },
  {
    id: 'html-replay', visual: 'loved', hashtags: '#HTML回放 #单文件分享 #交互式轨迹',
    copy: {
      zh: { label: 'HTML 回放', headline1: '一个文件', headline2: '装下整段旅程', sub1: '进度条与海拔图可拖动，路线标记同步移动，照片画廊支持键盘操作。', feature1: '拖动回放', feature2: '照片画廊', feature3: '隐私一致' },
      zhTW: { label: 'HTML 回放', headline1: '一個檔案', headline2: '裝下整段旅程', sub1: '進度列與海拔圖可拖曳，路線標記同步移動，照片畫廊支援鍵盤操作。', feature1: '拖曳回放', feature2: '照片畫廊', feature3: '隱私一致' },
      ja: { label: 'HTML リプレイ', headline1: '1 つのファイルに', headline2: '旅のすべてを', sub1: '進捗バーと標高グラフを操作でき、写真ギャラリーとキーボード操作に対応します。', feature1: 'スクラブ再生', feature2: '写真ギャラリー', feature3: 'プライバシーを維持' },
      ko: { label: 'HTML 재생', headline1: '하나의 파일에', headline2: '여행 전체를 담기', sub1: '진행 막대와 고도 그래프를 드래그하고 사진 갤러리와 키보드 조작을 사용할 수 있습니다.', feature1: '드래그 재생', feature2: '사진 갤러리', feature3: '개인정보 일관성' },
      es: { label: 'Reproducción HTML', headline1: 'Un archivo', headline2: 'con todo el viaje', sub1: 'Arrastra la línea de tiempo y el gráfico de altitud, con galería de fotos y teclado.', feature1: 'Reproducción arrastrable', feature2: 'Galería de fotos', feature3: 'Privacidad coherente' },
      en: { label: 'HTML replay', headline1: 'One file', headline2: 'with the whole journey', sub1: 'Scrub the progress bar and elevation chart, browse photos and use keyboard controls.', feature1: 'Interactive scrubbing', feature2: 'Photo gallery', feature3: 'Consistent privacy' }
    }
  },
  {
    id: 'team-markers', visual: 'crew', hashtags: '#团队标记 #实时组队 #集合点',
    copy: {
      zh: { label: '团队标记', headline1: '重要位置', headline2: '全队都看得见', sub1: '用六类临时标记共享集合点、补给、危险、风景与停车信息，并设置有效期。', feature1: '六类标记', feature2: '自定义标签', feature3: '自动过期' },
      zhTW: { label: '團隊標記', headline1: '重要位置', headline2: '全隊都看得見', sub1: '用六類臨時標記共享集合點、補給、危險、風景與停車資訊，並設定有效期。', feature1: '六類標記', feature2: '自訂標籤', feature3: '自動過期' },
      ja: { label: 'チームマーカー', headline1: '大事な場所を', headline2: 'チーム全員で共有', sub1: '待ち合わせ・補給・危険・景色・駐車を 6 種類のマーカーで共有し、有効時間を設定できます。', feature1: '6 種類', feature2: 'カスタムラベル', feature3: '自動で期限切れ' },
      ko: { label: '팀 마커', headline1: '중요한 위치를', headline2: '팀 전체가 함께 확인', sub1: '집결, 보급, 위험, 경치, 주차 등 6가지 임시 마커로 정보를 공유하고 만료 시간을 설정합니다.', feature1: '6가지 마커', feature2: '사용자 레이블', feature3: '자동 만료' },
      es: { label: 'Marcadores de equipo', headline1: 'Lugares importantes', headline2: 'visibles para todos', sub1: 'Comparte encuentros, suministros, peligros, vistas y aparcamiento con seis marcadores temporales.', feature1: 'Seis tipos', feature2: 'Etiquetas propias', feature3: 'Caducidad automática' },
      en: { label: 'Team markers', headline1: 'Important places', headline2: 'visible to the whole team', sub1: 'Share rally, supply, danger, scenic and parking points with six temporary marker types.', feature1: 'Six marker types', feature2: 'Custom labels', feature3: 'Automatic expiry' }
    }
  },
  {
    id: 'rally-spread', visual: 'event', hashtags: '#队长集合点 #团队分布 #活动领队',
    copy: {
      zh: { label: '集合与分布', headline1: '队伍散在各处', headline2: '也能掌握全队', sub1: '队长设置集合点，查看团队跨度与分布，一键框选所有队员。', feature1: '队长控制', feature2: '团队跨度', feature3: '一键框选' },
      zhTW: { label: '集合與分布', headline1: '隊伍散在各處', headline2: '也能掌握全隊', sub1: '隊長設定集合點，查看團隊跨度與分布，一鍵框選所有隊員。', feature1: '隊長控制', feature2: '團隊跨度', feature3: '一鍵框選' },
      ja: { label: '集合点と分布', headline1: '離れた隊列も', headline2: '全体を把握できる', sub1: 'リーダーが集合点を設定し、最遠距離と隊列の分布を確認、全員を地図に収めます。', feature1: 'リーダー操作', feature2: '最長距離', feature3: 'ワンタップで全員表示' },
      ko: { label: '집결과 분포', headline1: '흩어진 팀도', headline2: '전체를 한눈에', sub1: '리더가 집결점을 설정하고 최대 거리와 팀 분포를 확인하며 전체를 화면에 맞춥니다.', feature1: '리더 제어', feature2: '최대 거리', feature3: '전체 화면 맞춤' },
      es: { label: 'Encuentro y dispersión', headline1: 'Aunque el grupo se disperse', headline2: 'controla toda la equipo', sub1: 'El líder fija el encuentro, consulta la distancia máxima y encuadra a todos.', feature1: 'Control del líder', feature2: 'Distancia máxima', feature3: 'Encuadre del equipo' },
      en: { label: 'Rally and spread', headline1: 'Keep a spread-out team', headline2: 'in one clear view', sub1: 'Leaders set a rally point, check the farthest pair and fit the whole team on screen.', feature1: 'Leader control', feature2: 'Farthest pair', feature3: 'Fit whole team' }
    }
  },
  {
    id: 'encrypted-chat', visual: 'crew', hashtags: '#加密聊天 #实时组队 #隐私保护',
    copy: {
      zh: { label: '加密组队聊天', headline1: '位置与消息', headline2: '都经过加密', sub1: '邀请加入实时组队，位置与聊天使用加密通道，退出后清除本机会话。', feature1: '端到端加密', feature2: '限时房间', feature3: '退出清会话' },
      zhTW: { label: '加密組隊聊天', headline1: '位置與訊息', headline2: '都經過加密', sub1: '邀請加入即時組隊，位置與聊天使用加密通道，離開後清除本機工作階段。', feature1: '端到端加密', feature2: '限時房間', feature3: '離開清除工作階段' },
      ja: { label: '暗号化チームチャット', headline1: '位置もメッセージも', headline2: '暗号化して届ける', sub1: '招待でリアルタイムチームに参加。位置とチャットを暗号化し、退出時にローカルセッションを消去します。', feature1: 'エンドツーエンド暗号化', feature2: '時間制限ルーム', feature3: '退出時にセッション消去' },
      ko: { label: '암호화 팀 채팅', headline1: '위치와 메시지를', headline2: '암호화해 전달', sub1: '초대 링크로 실시간 팀에 참여하고 위치와 채팅을 암호화하며 나갈 때 로컬 세션을 지웁니다.', feature1: '종단간 암호화', feature2: '시간 제한 방', feature3: '나가면 세션 삭제' },
      es: { label: 'Chat de equipo cifrado', headline1: 'Posiciones y mensajes', headline2: 'con cifrado', sub1: 'Únete con una invitación; posiciones y chat viajan cifrados y la sesión local se borra al salir.', feature1: 'Cifrado de extremo a extremo', feature2: 'Salas temporales', feature3: 'Sesión local borrada' },
      en: { label: 'Encrypted team chat', headline1: 'Positions and messages', headline2: 'travel encrypted', sub1: 'Join by invite, keep positions and chat encrypted, and clear the local session on exit.', feature1: 'End-to-end encryption', feature2: 'Timed rooms', feature3: 'Clear session on exit' }
    }
  },
  {
    id: 'device-sync', visual: 'sync', hashtags: '#跨设备同步 #P2P #增量同步',
    copy: {
      zh: { label: '跨设备同步', headline1: '两台设备', headline2: '直接对上数据', sub1: '扫码配对，通过加密 WebRTC 通道增量同步已完成行程、节点与照片。', feature1: '扫码配对', feature2: '增量比对', feature3: '完整性校验' },
      zhTW: { label: '跨裝置同步', headline1: '兩台裝置', headline2: '直接對上資料', sub1: '掃碼配對，透過加密 WebRTC 通道增量同步已完成行程、節點與照片。', feature1: '掃碼配對', feature2: '增量比對', feature3: '完整性校驗' },
      ja: { label: '端末間同期', headline1: '2 台の端末で', headline2: 'データを直接同期', sub1: 'QR コードでペアリングし、暗号化 WebRTC 経由で完了した旅行、ノード、写真を増分同期します。', feature1: 'QR ペアリング', feature2: '増分比較', feature3: '整合性チェック' },
      ko: { label: '기기 간 동기화', headline1: '두 기기가', headline2: '데이터를 직접 동기화', sub1: 'QR 코드로 페어링하고 암호화된 WebRTC 채널로 완료된 여행, 노드, 사진을 증분 동기화합니다.', feature1: 'QR 페어링', feature2: '증분 비교', feature3: '무결성 검증' },
      es: { label: 'Sincronización entre dispositivos', headline1: 'Dos dispositivos', headline2: 'sincronizan sus datos', sub1: 'Empareja por QR y sincroniza viajes, puntos y fotos por WebRTC cifrado.', feature1: 'Emparejado QR', feature2: 'Comparación incremental', feature3: 'Verificación de integridad' },
      en: { label: 'Cross-device sync', headline1: 'Two devices', headline2: 'sync directly', sub1: 'Pair by QR and incrementally sync finished trips, waypoints and photos over encrypted WebRTC.', feature1: 'QR pairing', feature2: 'Incremental compare', feature3: 'Integrity verification' }
    }
  },
  {
    id: 'privacy-circles', visual: 'privacy', hashtags: '#隐私圈 #敏感节点 #分享控制',
    copy: {
      zh: { label: '隐私分享', headline1: '分享想要的', headline2: '留住私密的', sub1: '起终点隐私圈、敏感节点隐藏与独立起终点图标控制，导出前由你决定。', feature1: '隐私圈裁剪', feature2: '敏感节点隐藏', feature3: '起终点独立控制' },
      zhTW: { label: '隱私分享', headline1: '分享想要的', headline2: '留住私密的', sub1: '起終點隱私圈、敏感節點隱藏與獨立起終點圖示控制，匯出前由你決定。', feature1: '隱私圈裁切', feature2: '敏感節點隱藏', feature3: '起終點分開控制' },
      ja: { label: 'プライバシー共有', headline1: '共有したいものだけ', headline2: '残りは非公開に', sub1: '開始・終了のプライバシー円、敏感ノード、アイコン表示を輸出前に選べます。', feature1: 'プライバシー円', feature2: '敏感ノードを隠す', feature3: '開始・終了を個別制御' },
      ko: { label: '개인정보 보호 공유', headline1: '원하는 것만 공유하고', headline2: '비공개는 지키기', sub1: '출발·도착 개인정보 원, 민감한 노드 숨김, 아이콘 표시를 내보내기 전에 결정합니다.', feature1: '개인정보 원', feature2: '민감 노드 숨김', feature3: '출발·도착 개별 제어' },
      es: { label: 'Compartir con privacidad', headline1: 'Comparte lo que eliges', headline2: 'mantén el resto privado', sub1: 'Controla círculos de privacidad, nodos sensibles e iconos de inicio y fin antes de exportar.', feature1: 'Círculos de privacidad', feature2: 'Ocultar nodos sensibles', feature3: 'Inicio y fin independientes' },
      en: { label: 'Private sharing', headline1: 'Share what you choose', headline2: 'keep the rest private', sub1: 'Control privacy circles, sensitive waypoints and start/end icons before export.', feature1: 'Privacy-circle cropping', feature2: 'Hide sensitive nodes', feature3: 'Independent start/end' }
    }
  },
  {
    id: 'safety-checkin', visual: 'safety', hashtags: '#报平安 #SOS #安全报备',
    copy: {
      zh: { label: '安全报备', headline1: '出门有记录', headline2: '报平安更简单', sub1: '录制地图中手动报平安或触发 SOS，支持定时报平安与本地安全联系人。', feature1: '手动报平安', feature2: '定时报备', feature3: 'SOS 振动提醒' },
      zhTW: { label: '安全報備', headline1: '出門有記錄', headline2: '報平安更簡單', sub1: '錄製地圖中手動報平安或觸發 SOS，支援定時報備與本機安全聯絡人。', feature1: '手動報平安', feature2: '定時報備', feature3: 'SOS 振動提醒' },
      ja: { label: '安全チェックイン', headline1: '記録を残しながら', headline2: '無事を知らせる', sub1: '記録マップから手動チェックインや SOS を実行。定時報告とローカルの緊急連絡先にも対応します。', feature1: '手動チェックイン', feature2: '定時レポート', feature3: 'SOS は振動通知' },
      ko: { label: '안전 체크인', headline1: '기록을 남기며', headline2: '안부를 쉽게 전하기', sub1: '기록 지도에서 수동 체크인이나 SOS를 실행하고 예약 보고와 로컬 비상 연락처를 사용합니다.', feature1: '수동 체크인', feature2: '예약 보고', feature3: 'SOS 진동 알림' },
      es: { label: 'Check-in de seguridad', headline1: 'Registra el viaje', headline2: 'y avisa que estás bien', sub1: 'Envía check-ins o SOS desde el mapa, programa avisos y guarda contactos locales.', feature1: 'Check-in manual', feature2: 'Avisos programados', feature3: 'SOS con vibración' },
      en: { label: 'Safety check-in', headline1: 'Keep a trip record', headline2: 'and share a check-in', sub1: 'Send manual check-ins or SOS from the recording map, with scheduled reports and local contacts.', feature1: 'Manual check-in', feature2: 'Scheduled reports', feature3: 'Vibration-only SOS' }
    }
  },
  {
    id: 'notification-channels', visual: 'bell', hashtags: '#消息通知 #Webhook #邮件报备',
    copy: {
      zh: { label: '通知渠道', headline1: '安全消息', headline2: '发到你常用的地方', sub1: '支持企业微信、飞书、钉钉、Telegram、ntfy、Bark、Webhook 与 SMTP 邮件。', feature1: '多渠道', feature2: 'SMTP 预设', feature3: '凭据本地保存' },
      zhTW: { label: '通知渠道', headline1: '安全訊息', headline2: '發到你常用的地方', sub1: '支援企業微信、飛書、釘釘、Telegram、ntfy、Bark、Webhook 與 SMTP 郵件。', feature1: '多渠道', feature2: 'SMTP 預設', feature3: '憑證本機保存' },
      ja: { label: '通知チャンネル', headline1: '安全メッセージを', headline2: '普段使う場所へ', sub1: 'WeCom、Feishu、DingTalk、Telegram、ntfy、Bark、Webhook、SMTP メールに対応します。', feature1: '複数チャンネル', feature2: 'SMTP プリセット', feature3: '認証情報は端末内' },
      ko: { label: '알림 채널', headline1: '안전 메시지를', headline2: '자주 쓰는 곳으로', sub1: '기업 웨이신, 페이서, 딩톡, Telegram, ntfy, Bark, 웹훅, SMTP 이메일을 지원합니다.', feature1: '다중 채널', feature2: 'SMTP 사전 설정', feature3: '자격 증명 로컬 저장' },
      es: { label: 'Canales de notificación', headline1: 'Mensajes de seguridad', headline2: 'donde tú los usas', sub1: 'Compatible con WeCom, Feishu, DingTalk, Telegram, ntfy, Bark, webhooks y SMTP.', feature1: 'Múltiples canales', feature2: 'Ajustes SMTP', feature3: 'Credenciales locales' },
      en: { label: 'Notification channels', headline1: 'Safety messages', headline2: 'where you already are', sub1: 'Use WeCom, Feishu, DingTalk, Telegram, ntfy, Bark, custom webhooks or SMTP email.', feature1: 'Multiple channels', feature2: 'SMTP presets', feature3: 'Local credentials' }
    }
  },
  {
    id: 'low-battery-reports', visual: 'battery', hashtags: '#低电量报备 #自动报平安 #电量提醒',
    copy: {
      zh: { label: '低电量报备', headline1: '电量每降一步', headline2: '重要的人都知道', sub1: '从充电基线起每下降 5% 自动报告，大跨度合并，冷却状态可跨刷新保存。', feature1: '每 5% 报告', feature2: '大跨度合并', feature3: '状态持久化' },
      zhTW: { label: '低電量報備', headline1: '電量每降一步', headline2: '重要的人都知道', sub1: '從充電基線起每下降 5% 自動報告，大跨度合併，冷卻狀態可跨重新整理保存。', feature1: '每 5% 報告', feature2: '大跨度合併', feature3: '狀態持久化' },
      ja: { label: '低バッテリー報告', headline1: 'バッテリーが下がるたび', headline2: '大切な人へお知らせ', sub1: '充電基準から 5% 下がるごとに自動報告。大きな低下はまとめ、冷却状態も保存します。', feature1: '5% ごとに報告', feature2: '大きな低下を集約', feature3: '状態を保存' },
      ko: { label: '배터리 부족 보고', headline1: '배터리가 떨어질 때', headline2: '중요한 사람에게 알림', sub1: '충전 기준에서 5% 떨어질 때마다 자동 보고하고 큰 하락은 합치며 쿨다운 상태를 저장합니다.', feature1: '5% 간격 보고', feature2: '큰 하락 통합', feature3: '상태 유지' },
      es: { label: 'Avisos de batería baja', headline1: 'Cuando baja la batería', headline2: 'tu gente lo sabe', sub1: 'Avisa cada 5% desde la carga base, agrupa caídas grandes y conserva el estado de enfriamiento.', feature1: 'Aviso cada 5%', feature2: 'Caídas agrupadas', feature3: 'Estado persistente' },
      en: { label: 'Low-battery reports', headline1: 'As battery drops', headline2: 'your people know', sub1: 'Report every 5% from the charging baseline, coalesce large drops and persist cooldown state.', feature1: 'Every 5%', feature2: 'Coalesced drops', feature3: 'Persistent state' }
    }
  },
  {
    id: 'million-point-performance', visual: 'performance', hashtags: '#百万点 #大轨迹 #性能优化',
    copy: {
      zh: { label: '大轨迹性能', headline1: '百万个轨迹点', headline2: '也能顺畅处理', sub1: '导入、存储、Worker、地图、编辑与导出全流程针对大数据优化。', feature1: 'Worker 计算', feature2: '分页读取', feature3: '有界预览' },
      zhTW: { label: '大軌跡效能', headline1: '百萬個軌跡點', headline2: '也能順暢處理', sub1: '匯入、儲存、Worker、地圖、編輯與匯出全流程針對大數據最佳化。', feature1: 'Worker 計算', feature2: '分頁讀取', feature3: '有界預覽' },
      ja: { label: '大規模軌跡性能', headline1: '100 万点の軌跡も', headline2: '軽快に扱える', sub1: '読み込み・保存・Worker・地図・編集・出力まで、大規模データ向けに最適化しています。', feature1: 'Worker 計算', feature2: 'ページング読み取り', feature3: '限定プレビュー' },
      ko: { label: '대용량 경로 성능', headline1: '백만 개 경로 점도', headline2: '부드럽게 처리', sub1: '가져오기, 저장, 워커, 지도, 편집, 내보내기 전체를 대용량 데이터에 맞게 최적화했습니다.', feature1: '워커 계산', feature2: '페이지 읽기', feature3: '제한 미리보기' },
      es: { label: 'Rendimiento con rutas grandes', headline1: 'Un millón de puntos', headline2: 'con un flujo fluido', sub1: 'Importación, almacenamiento, Workers, mapa, edición y exportación optimizados para datos grandes.', feature1: 'Cálculo en Workers', feature2: 'Lectura paginada', feature3: 'Vista previa limitada' },
      en: { label: 'Large-track performance', headline1: 'A million track points', headline2: 'with a smoother workflow', sub1: 'Optimize import, storage, Workers, map, editing and export for large datasets.', feature1: 'Worker compute', feature2: 'Paged reads', feature3: 'Bounded previews' }
    }
  },
  {
    id: 'backup-restore', visual: 'data', hashtags: '#加密备份 #恢复演练 #数据迁移',
    copy: {
      zh: { label: '备份与恢复', headline1: '换设备之前', headline2: '先把数据准备好', sub1: '加密整库备份、完整性校验、冲突处理和恢复演练，过程不触碰真实行程。', feature1: '加密备份', feature2: '恢复演练', feature3: '失败回滚' },
      zhTW: { label: '備份與還原', headline1: '換裝置之前', headline2: '先把資料準備好', sub1: '加密整庫備份、完整性校驗、衝突處理與還原演練，過程不觸碰真實行程。', feature1: '加密備份', feature2: '還原演練', feature3: '失敗回滾' },
      ja: { label: 'バックアップと復元', headline1: '機種変更の前に', headline2: 'データを準備', sub1: '暗号化バックアップ、整合性確認、競合処理、復元リハーサルを実際の旅行に触れず実行できます。', feature1: '暗号化バックアップ', feature2: '復元リハーサル', feature3: '失敗時にロールバック' },
      ko: { label: '백업과 복원', headline1: '기기를 바꾸기 전', headline2: '데이터를 준비하세요', sub1: '암호화 백업, 무결성 검증, 충돌 처리, 복원 연습을 실제 여행에 영향을 주지 않고 수행합니다.', feature1: '암호화 백업', feature2: '복원 연습', feature3: '실패 시 롤백' },
      es: { label: 'Copia y restauración', headline1: 'Antes de cambiar de dispositivo', headline2: 'prepara tus datos', sub1: 'Copias cifradas, verificación, gestión de conflictos y ensayos de restauración aislados.', feature1: 'Copias cifradas', feature2: 'Ensayo de restauración', feature3: 'Reversión ante fallos' },
      en: { label: 'Backup and restore', headline1: 'Before you switch devices', headline2: 'prepare your data', sub1: 'Encrypted full backups, integrity checks, conflict handling and isolated restore rehearsals.', feature1: 'Encrypted backup', feature2: 'Restore rehearsal', feature3: 'Rollback on failure' }
    }
  },
  {
    id: 'storage-health', visual: 'data', hashtags: '#存储健康 #数据修复 #隔离区',
    copy: {
      zh: { label: '存储健康', headline1: '数据有问题', headline2: '先隔离再处理', sub1: '检查孤立记录、重复轨迹点、缺失照片与快照完整性，异常记录进入隔离区。', feature1: '只读检查', feature2: '损坏隔离', feature3: '可备份恢复' },
      zhTW: { label: '儲存健康', headline1: '資料有問題', headline2: '先隔離再處理', sub1: '檢查孤立記錄、重複軌跡點、缺失照片與快照完整性，異常記錄進入隔離區。', feature1: '唯讀檢查', feature2: '損壞隔離', feature3: '可備份還原' },
      ja: { label: 'ストレージ健全性', headline1: '問題のあるデータは', headline2: '隔離してから処理', sub1: '孤立レコード、重複点、欠落写真、スナップショット整合性を確認し、異常を隔離します。', feature1: '読み取り専用チェック', feature2: '異常を隔離', feature3: 'バックアップと復元可能' },
      ko: { label: '저장소 상태', headline1: '문제가 있는 데이터는', headline2: '격리한 뒤 처리', sub1: '고립 기록, 중복 점, 누락 사진, 스냅샷 무결성을 검사하고 이상 기록을 격리합니다.', feature1: '읽기 전용 검사', feature2: '손상 격리', feature3: '백업·복원 가능' },
      es: { label: 'Salud del almacenamiento', headline1: 'Datos con problemas', headline2: 'primero aislados', sub1: 'Comprueba registros huérfanos, duplicados, fotos ausentes y snapshots antes de actuar.', feature1: 'Revisión de solo lectura', feature2: 'Aislamiento de daños', feature3: 'Copia y restauración' },
      en: { label: 'Storage health', headline1: 'Problematic records', headline2: 'isolated before action', sub1: 'Check orphaned records, duplicate fixes, missing photos and snapshot integrity, then quarantine issues.', feature1: 'Read-only checks', feature2: 'Damage quarantine', feature3: 'Backup and restore' }
    }
  },
  {
    id: 'streaming-import', visual: 'data', hashtags: '#流式导入 #GPX #ZIP备份',
    copy: {
      zh: { label: '流式导入', headline1: '大文件导入', headline2: '不必一次性吃满内存', sub1: 'GPX 与 ZIP 分批读取、流式写入，支持取消、损坏条目隔离和事务回滚。', feature1: '分批写入', feature2: '可取消', feature3: '事务回滚' },
      zhTW: { label: '串流匯入', headline1: '大檔案匯入', headline2: '不必一次吃滿記憶體', sub1: 'GPX 與 ZIP 分批讀取、串流寫入，支援取消、損壞條目隔離與交易回滾。', feature1: '分批寫入', feature2: '可取消', feature3: '交易回滾' },
      ja: { label: 'ストリーミング取り込み', headline1: '大きなファイルも', headline2: 'メモリにまとめ込まない', sub1: 'GPX と ZIP を分割読み込み・書き込みし、キャンセル、破損エントリ隔離、ロールバックに対応します。', feature1: '分割書き込み', feature2: 'キャンセル可能', feature3: 'トランザクション復元' },
      ko: { label: '스트리밍 가져오기', headline1: '큰 파일도', headline2: '메모리에 한 번에 담지 않기', sub1: 'GPX와 ZIP을 나눠 읽고 기록하며 취소, 손상 항목 격리, 트랜잭션 롤백을 지원합니다.', feature1: '분할 기록', feature2: '취소 가능', feature3: '트랜잭션 롤백' },
      es: { label: 'Importación por streaming', headline1: 'Archivos grandes', headline2: 'sin cargar toda la memoria', sub1: 'Lee y escribe GPX y ZIP por lotes, con cancelación, aislamiento de errores y reversión.', feature1: 'Escritura por lotes', feature2: 'Cancelable', feature3: 'Reversión transaccional' },
      en: { label: 'Streaming import', headline1: 'Large files', headline2: 'without loading everything', sub1: 'Read and write GPX and ZIP in batches, with cancellation, damaged-entry isolation and rollback.', feature1: 'Batched writes', feature2: 'Cancelable', feature3: 'Transactional rollback' }
    }
  },
  {
    id: 'offline-pwa', visual: 'overland', hashtags: '#离线PWA #冷启动 #添加到桌面',
    copy: {
      zh: { label: '离线 PWA', headline1: '缓存过的界面', headline2: '离线也能打开', sub1: 'Service Worker 支持离线入口与冷启动，已缓存瓦片可继续使用，在线服务仍需联网。', feature1: '离线入口', feature2: '冷启动恢复', feature3: '缓存瓦片' },
      zhTW: { label: '離線 PWA', headline1: '快取過的介面', headline2: '離線也能開啟', sub1: 'Service Worker 支援離線入口與冷啟動，已快取圖磚可繼續使用，線上服務仍需連線。', feature1: '離線入口', feature2: '冷啟動恢復', feature3: '快取圖磚' },
      ja: { label: 'オフライン PWA', headline1: 'キャッシュした画面は', headline2: 'オフラインで開ける', sub1: 'Service Worker がオフライン入口とコールドスタートに対応。キャッシュ済みタイルは利用できます。', feature1: 'オフライン入口', feature2: 'コールドスタート復帰', feature3: 'キャッシュタイル' },
      ko: { label: '오프라인 PWA', headline1: '캐시한 화면은', headline2: '오프라인에서도 열기', sub1: '서비스 워커가 오프라인 진입점과 콜드 스타트를 지원하며 캐시한 타일을 계속 사용할 수 있습니다.', feature1: '오프라인 진입점', feature2: '콜드 스타트 복구', feature3: '캐시 타일' },
      es: { label: 'PWA sin conexión', headline1: 'Pantallas guardadas', headline2: 'que abren sin conexión', sub1: 'El Service Worker permite entrada sin conexión y arranque en frío; los servicios en línea siguen necesitando red.', feature1: 'Entrada sin conexión', feature2: 'Arranque en frío', feature3: 'Mosaicos en caché' },
      en: { label: 'Offline PWA', headline1: 'Cached screens', headline2: 'that open offline', sub1: 'Service Worker supports offline entry and cold start; cached tiles work, online services still need a network.', feature1: 'Offline entry', feature2: 'Cold-start recovery', feature3: 'Cached tiles' }
    }
  },
  {
    id: 'six-languages', visual: 'crossBorder', hashtags: '#六语言 #多语言 #国际化',
    copy: {
      zh: { label: '六语界面', headline1: '走得更远', headline2: '也用熟悉的语言', sub1: '简体、繁体、英语、日语、韩语与西班牙语，覆盖界面、日期、导出和重走语音。', feature1: '六种语言', feature2: '自动识别', feature3: '导出同步翻译' },
      zhTW: { label: '六語介面', headline1: '走得更遠', headline2: '也用熟悉的語言', sub1: '簡體、繁體、英語、日語、韓語與西班牙語，涵蓋介面、日期、匯出與重走語音。', feature1: '六種語言', feature2: '自動辨識', feature3: '匯出同步翻譯' },
      ja: { label: '6 言語インターフェース', headline1: '遠くへ行っても', headline2: '慣れた言語で', sub1: '簡体字・繁体字・英語・日本語・韓国語・スペイン語で、画面、日付、出力、音声案内に対応します。', feature1: '6 言語', feature2: '自動判別', feature3: '出力も翻訳' },
      ko: { label: '6개 언어 UI', headline1: '멀리 가도', headline2: '익숙한 언어로', sub1: '간체, 번체, 영어, 일본어, 한국어, 스페인어로 화면, 날짜, 내보내기, 음성 안내를 지원합니다.', feature1: '6개 언어', feature2: '자동 감지', feature3: '내보내기 번역' },
      es: { label: 'Seis idiomas', headline1: 'Llega más lejos', headline2: 'en tu idioma', sub1: 'Chino simplificado y tradicional, inglés, japonés, coreano y español en interfaz, fechas y exportaciones.', feature1: 'Seis idiomas', feature2: 'Detección automática', feature3: 'Exportaciones traducidas' },
      en: { label: 'Six-language UI', headline1: 'Go farther', headline2: 'in a familiar language', sub1: 'Simplified and Traditional Chinese, English, Japanese, Korean and Spanish across UI, dates and exports.', feature1: 'Six languages', feature2: 'Auto detection', feature3: 'Translated exports' }
    }
  },
  {
    id: 'camera-capture', visual: 'field', hashtags: '#相机拍照 #镜头选择 #照片节点',
    copy: {
      zh: { label: '相机拍照', headline1: '拿起就拍', headline2: '定位同步留下', sub1: '能力驱动镜头选择与硬件变焦，ImageCapture 优先，异常后可从相册导入。', feature1: '镜头选择', feature2: '硬件变焦', feature3: '中断恢复' },
      zhTW: { label: '相機拍照', headline1: '拿起就拍', headline2: '定位同步留下', sub1: '能力驅動鏡頭選擇與硬體變焦，ImageCapture 優先，異常後可從相簿匯入。', feature1: '鏡頭選擇', feature2: '硬體變焦', feature3: '中斷恢復' },
      ja: { label: 'カメラ撮影', headline1: '撮影と同時に', headline2: '位置も記録', sub1: '利用可能なレンズと光学ズームを表示。ImageCapture を優先し、中断後はアルバムから読み込めます。', feature1: 'レンズ選択', feature2: '光学ズーム', feature3: '中断から復帰' },
      ko: { label: '카메라 촬영', headline1: '찰칵 찍는 순간', headline2: '위치도 함께 기록', sub1: '사용 가능한 렌즈와 하드웨어 줌을 보여주고 ImageCapture를 우선 사용하며 중복 복구를 지원합니다.', feature1: '렌즈 선택', feature2: '하드웨어 줌', feature3: '중단 복구' },
      es: { label: 'Cámara integrada', headline1: 'Captura al instante', headline2: 'con la posición', sub1: 'Elige lentes y zoom disponibles, prioriza ImageCapture y permite importar del álbum tras un error.', feature1: 'Selección de lente', feature2: 'Zoom de hardware', feature3: 'Recuperación de cámara' },
      en: { label: 'Camera capture', headline1: 'Capture the moment', headline2: 'with the location', sub1: 'Choose available lenses and hardware zoom, prefer ImageCapture and recover with album import.', feature1: 'Lens selection', feature2: 'Hardware zoom', feature3: 'Interruption recovery' }
    }
  },
  {
    id: 'oled-pocket-lock', visual: 'oled', hashtags: '#OLED #口袋锁 #夜间记录',
    copy: {
      zh: { label: 'OLED 口袋锁', headline1: '屏幕黑下来', headline2: '记录继续向前', sub1: '纯黑口袋锁、可调前景亮度与相机滑钮，适配手机、平板和短屏。', feature1: '纯黑界面', feature2: '亮度可调', feature3: '响应式布局' },
      zhTW: { label: 'OLED 口袋鎖', headline1: '螢幕黑下來', headline2: '記錄繼續向前', sub1: '純黑口袋鎖、可調前景亮度與相機滑鈕，適配手機、平板與短螢幕。', feature1: '純黑介面', feature2: '亮度可調', feature3: '響應式版面' },
      ja: { label: 'OLED ポケットロック', headline1: '画面を暗くしても', headline2: '記録は続く', sub1: '黒画面、前景輝度調整、カメラスライダーを備え、スマートフォン・タブレット・短い画面に対応します。', feature1: '黒画面', feature2: '輝度調整', feature3: 'レスポンシブ表示' },
      ko: { label: 'OLED 포켓 록', headline1: '화면이 꺼져도', headline2: '기록은 계속', sub1: '검은 화면, 전경 밝기 조절, 카메라 슬라이더를 제공하고 휴대폰·태블릿·짧은 화면에 맞춥니다.', feature1: '검은 화면', feature2: '밝기 조절', feature3: '반응형 레이아웃' },
      es: { label: 'Bloqueo OLED', headline1: 'Aunque la pantalla se apague', headline2: 'el registro sigue', sub1: 'Pantalla negra, brillo ajustable y control de cámara para móviles, tabletas y pantallas bajas.', feature1: 'Pantalla negra', feature2: 'Brillo ajustable', feature3: 'Diseño adaptable' },
      en: { label: 'OLED pocket lock', headline1: 'When the screen goes black', headline2: 'recording continues', sub1: 'True-black lock, adjustable foreground brightness and camera slider for phones, tablets and short screens.', feature1: 'True-black UI', feature2: 'Adjustable brightness', feature3: 'Responsive layout' }
    }
  },
  {
    id: 'super-power-saver', visual: 'saver', hashtags: '#超级省电 #纯黑屏幕 #OLED',
    copy: {
      zh: { label: '超级省电', headline1: '纯黑省电屏', headline2: '把电量留给旅程', sub1: '保持录制、定位和屏幕唤醒，双指长按 10 秒返回仪表盘。', feature1: '纯黑显示', feature2: '保持唤醒', feature3: '双指退出' },
      zhTW: { label: '超級省電', headline1: '純黑省電螢幕', headline2: '把電量留給旅程', sub1: '保持錄製、定位與螢幕喚醒，雙指長按 10 秒返回儀表板。', feature1: '純黑顯示', feature2: '保持喚醒', feature3: '雙指退出' },
      ja: { label: 'スーパー省電力', headline1: '黒画面で省電力', headline2: 'バッテリーを旅に残す', sub1: '記録・位置情報・画面起動を維持し、2 本指で 10 秒長押しするとダッシュボードに戻ります。', feature1: '黒画面', feature2: '画面を維持', feature3: '2 本指で終了' },
      ko: { label: '슈퍼 절전', headline1: '검은 화면으로 절전하며', headline2: '배터리를 여행에 남기기', sub1: '기록, 위치, 화면 깨우움을 유지하고 두 손가락으로 10초 길게 눌러 대시보드로 돌아갑니다.', feature1: '검은 화면', feature2: '깨우움 유지', feature3: '두 손가락 종료' },
      es: { label: 'Ahorro super', headline1: 'Pantalla negra', headline2: 'y batería para el viaje', sub1: 'Mantiene grabación, ubicación y pantalla activa; vuelve con una pulsación de dos dedos de 10 s.', feature1: 'Pantalla negra', feature2: 'Mantiene activo', feature3: 'Salida con dos dedos' },
      en: { label: 'Super power saver', headline1: 'A true-black saver', headline2: 'that saves power for the trip', sub1: 'Keep recording, location and wake lock active; return with a two-finger 10-second hold.', feature1: 'True-black display', feature2: 'Wake lock active', feature3: 'Two-finger exit' }
    }
  },
  {
    id: 'native-background-location', visual: 'native', hashtags: '#原生后台定位 #Android #iOS',
    copy: {
      zh: { label: '原生后台定位', headline1: '切到后台', headline2: '轨迹仍有本地队列', sub1: 'Android 与 iOS 原生壳共享后台定位服务，持久化缓冲并在恢复后按轨迹时间拼接。', feature1: '原生队列', feature2: '持久化恢复', feature3: 'Web 自动降级' },
      zhTW: { label: '原生背景定位', headline1: '切到背景', headline2: '軌跡仍有本機佇列', sub1: 'Android 與 iOS 原生殼共享背景定位服務，持久化緩衝並在恢復後依軌跡時間拼接。', feature1: '原生佇列', feature2: '持久化恢復', feature3: 'Web 自動降級' },
      ja: { label: 'ネイティブ背景位置情報', headline1: 'バックグラウンドでも', headline2: '軌跡を端末に蓄積', sub1: 'Android と iOS のネイティブシェルで共有し、永続キューから軌跡の時刻に合わせて復元します。', feature1: 'ネイティブキュー', feature2: '永続化と復元', feature3: 'Web へ自動フォールバック' },
      ko: { label: '네이티브 백그라운드 위치', headline1: '백그라운드에서도', headline2: '경로를 기기에 버퍼링', sub1: 'Android와 iOS 네이티브 셸이 백그라운드 위치 서비스를 공유하고 복구 시 경로 시간에 맞춰 이어 붙입니다.', feature1: '네이티브 큐', feature2: '영구 복구', feature3: 'Web 자동 대체' },
      es: { label: 'Ubicación nativa en segundo plano', headline1: 'En segundo plano', headline2: 'la ruta sigue en cola', sub1: 'Android e iOS comparten un servicio nativo con búfer persistente y recuperación por tiempo de ruta.', feature1: 'Cola nativa', feature2: 'Recuperación persistente', feature3: 'Alternativa Web' },
      en: { label: 'Native background location', headline1: 'In the background', headline2: 'tracks stay in a local queue', sub1: 'Android and iOS share a native service with durable buffering and timestamp-based recovery.', feature1: 'Native queue', feature2: 'Durable recovery', feature3: 'Web fallback' }
    }
  },
  {
    id: 'unsigned-ios-ipa', visual: 'ios', hashtags: '#iOS #IPA #自签安装',
    copy: {
      zh: { label: 'iOS 安装包', headline1: '没有 Mac', headline2: '也能拿到 IPA', sub1: 'GitHub Actions 在云端 macOS 构建未签名 IPA，可下载后使用自签工具安装。', feature1: '云端构建', feature2: '未签名 IPA', feature3: '自签教程' },
      zhTW: { label: 'iOS 安裝包', headline1: '沒有 Mac', headline2: '也能拿到 IPA', sub1: 'GitHub Actions 在雲端 macOS 建置未簽章 IPA，可下載後使用自簽工具安裝。', feature1: '雲端建置', feature2: '未簽章 IPA', feature3: '自簽教學' },
      ja: { label: 'iOS インストールパッケージ', headline1: 'Mac がなくても', headline2: 'IPA を入手できる', sub1: 'GitHub Actions の macOS ランナーで未署名 IPA を構築し、自己署名ツールでインストールできます。', feature1: 'クラウドビルド', feature2: '未署名 IPA', feature3: '自己署名ガイド' },
      ko: { label: 'iOS 설치 패키지', headline1: 'Mac이 없어도', headline2: 'IPA를 받을 수 있습니다', sub1: 'GitHub Actions macOS 러너에서 서명되지 않은 IPA를 빌드하고 자체 서명 도구로 설치할 수 있습니다.', feature1: '클라우드 빌드', feature2: '서명 없는 IPA', feature3: '자체 서명 가이드' },
      es: { label: 'Paquete para iOS', headline1: 'Sin un Mac', headline2: 'también puedes obtener el IPA', sub1: 'GitHub Actions compila un IPA sin firmar en macOS y puedes instalarlo con herramientas de firma propia.', feature1: 'Compilación en la nube', feature2: 'IPA sin firmar', feature3: 'Guía de firma propia' },
      en: { label: 'iOS package', headline1: 'No Mac required', headline2: 'to get the IPA', sub1: 'GitHub Actions builds an unsigned IPA on macOS; download and install it with a self-signing tool.', feature1: 'Cloud build', feature2: 'Unsigned IPA', feature3: 'Self-signing guide' }
    }
  },
  {
    id: 'tianditu-byok', visual: 'tianditu', hashtags: '#天地图 #BYOK #自定义底图',
    copy: {
      zh: { label: '天地图 BYOK', headline1: '带上自己的 Key', headline2: '选择天地图底图', sub1: '应用 Key 保存在本机，安全密钥仅由你的代理在服务端追加，浏览器不接触 sk。', feature1: '应用 Key 本机保存', feature2: '安全代理前缀', feature3: '官方 WMTS 栅格' },
      zhTW: { label: '天地圖 BYOK', headline1: '帶上自己的 Key', headline2: '選擇天地圖底圖', sub1: '應用 Key 保存在本機，安全金鑰僅由你的代理在服務端追加，瀏覽器不接觸 sk。', feature1: '應用 Key 本機保存', feature2: '安全代理前綴', feature3: '官方 WMTS 柵格' },
      ja: { label: '天地図 BYOK', headline1: '自分の Key で', headline2: '天地図の背景を選ぶ', sub1: 'アプリ Key は端末内に保存。安全 Key はプロキシがサーバー側で追加し、ブラウザーには渡しません。', feature1: 'アプリ Key を端末内保存', feature2: '安全プロキシ接頭辞', feature3: '公式 WMTS ラスター' },
      ko: { label: '티엔디투 BYOK', headline1: '내 Key로', headline2: '티엔디투 배경지도 선택', sub1: '앱 Key는 기기에 저장하고 보안 Key는 프록시가 서버에서 추가하며 브라우저에는 노출하지 않습니다.', feature1: '앱 Key 로컬 저장', feature2: '보안 프록시 접두사', feature3: '공식 WMTS 래스터' },
      es: { label: 'Tianditu BYOK', headline1: 'Usa tu propia Key', headline2: 'y elige Tianditu', sub1: 'La clave de aplicación se guarda localmente; el proxy añade la clave de seguridad solo en el servidor.', feature1: 'Key local', feature2: 'Prefijo de proxy', feature3: 'WMTS raster oficial' },
      en: { label: 'Tianditu BYOK', headline1: 'Bring your own Key', headline2: 'and choose Tianditu', sub1: 'Keep the application key local; your proxy appends the security key server-side, away from the browser.', feature1: 'Local application key', feature2: 'Secure proxy prefix', feature3: 'Official WMTS raster' }
    }
  }
];

export const PROMO_CAMPAIGN_RESOURCES = Object.fromEntries(
  PROMO_CAMPAIGNS.map((campaign) => [campaign.id, campaign.copy])
) as Record<string, Record<PromoCampaignLanguage, PromoCampaignCopy>>;

export const PROMO_CAMPAIGN_LANGUAGE_RESOURCES: Record<PromoCampaignLanguage, Record<string, PromoCampaignCopy>> = {
  zh: Object.fromEntries(PROMO_CAMPAIGNS.map((campaign) => [campaign.id, campaign.copy.zh])),
  zhTW: Object.fromEntries(PROMO_CAMPAIGNS.map((campaign) => [campaign.id, campaign.copy.zhTW])),
  ja: Object.fromEntries(PROMO_CAMPAIGNS.map((campaign) => [campaign.id, campaign.copy.ja])),
  ko: Object.fromEntries(PROMO_CAMPAIGNS.map((campaign) => [campaign.id, campaign.copy.ko])),
  es: Object.fromEntries(PROMO_CAMPAIGNS.map((campaign) => [campaign.id, campaign.copy.es])),
  en: Object.fromEntries(PROMO_CAMPAIGNS.map((campaign) => [campaign.id, campaign.copy.en]))
};
