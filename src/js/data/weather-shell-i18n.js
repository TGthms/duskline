'use strict';
(function (global) {
  const skyKeys = ['skyPreview','interestingSkies','moon','moonrise','moonset','nextFullMoon','goldenHour','savePostcard','illumination'];
  const sky = {
    "en": ["Sky preview", "Interesting skies", "Moon", "Moonrise", "Moonset", "Next full moon", "Golden hour", "Save postcard", "Illumination"],
    "es": ["Vista previa del cielo", "Cielos destacados", "Luna", "Salida de la luna", "Puesta de la luna", "Próxima luna llena", "Hora dorada", "Guardar postal", "Iluminación"],
    "fr": ["Aperçu du ciel", "Ciels remarquables", "Lune", "Lever de lune", "Coucher de lune", "Prochaine pleine lune", "Heure dorée", "Enregistrer la carte", "Éclairement"],
    "de": ["Himmelsvorschau", "Besondere Himmel", "Mond", "Mondaufgang", "Monduntergang", "Nächster Vollmond", "Goldene Stunde", "Postkarte speichern", "Beleuchtung"],
    "it": ["Anteprima del cielo", "Cieli suggestivi", "Luna", "Sorgere della Luna", "Tramonto della Luna", "Prossima luna piena", "Ora d’oro", "Salva cartolina", "Illuminazione"],
    "pt-BR": ["Prévia do céu", "Céus em destaque", "Lua", "Nascer da Lua", "Pôr da Lua", "Próxima lua cheia", "Hora dourada", "Salvar cartão-postal", "Iluminação"],
    "pt-PT": ["Pré-visualização do céu", "Céus em destaque", "Lua", "Nascer da Lua", "Pôr da Lua", "Próxima lua cheia", "Hora dourada", "Guardar postal", "Iluminação"],
    "nl": ["Hemelvoorbeeld", "Bijzondere luchten", "Maan", "Maansopkomst", "Maansondergang", "Volgende volle maan", "Gouden uur", "Ansichtkaart opslaan", "Verlichting"],
    "da": ["Forhåndsvis himlen", "Særlige himle", "Måne", "Måneopgang", "Månenedgang", "Næste fuldmåne", "Den gyldne time", "Gem postkort", "Belysning"],
    "sv": ["Förhandsvisa himlen", "Vackra himlar", "Måne", "Månuppgång", "Månnedgång", "Nästa fullmåne", "Gyllene timmen", "Spara vykort", "Belysning"],
    "nb": ["Forhåndsvis himmelen", "Spennende himler", "Måne", "Måneoppgang", "Månenedgang", "Neste fullmåne", "Den gylne timen", "Lagre postkort", "Belysning"],
    "fi": ["Taivaan esikatselu", "Näyttävät taivaat", "Kuu", "Kuunnousu", "Kuunlasku", "Seuraava täysikuu", "Kultainen tunti", "Tallenna postikortti", "Valaistu osuus"],
    "pl": ["Podgląd nieba", "Ciekawe niebo", "Księżyc", "Wschód Księżyca", "Zachód Księżyca", "Następna pełnia", "Złota godzina", "Zapisz pocztówkę", "Oświetlenie"],
    "cs": ["Náhled oblohy", "Zajímavá obloha", "Měsíc", "Východ Měsíce", "Západ Měsíce", "Příští úplněk", "Zlatá hodina", "Uložit pohlednici", "Osvětlení"],
    "hu": ["Égbolt előnézete", "Különleges égboltok", "Hold", "Holdkelte", "Holdnyugta", "Következő telihold", "Aranyóra", "Képeslap mentése", "Megvilágítottság"],
    "ro": ["Previzualizarea cerului", "Cer spectaculos", "Lună", "Răsăritul Lunii", "Apusul Lunii", "Următoarea lună plină", "Ora de aur", "Salvează cartea poștală", "Iluminare"],
    "el": ["Προεπισκόπηση ουρανού", "Εντυπωσιακοί ουρανοί", "Σελήνη", "Ανατολή Σελήνης", "Δύση Σελήνης", "Επόμενη πανσέληνος", "Χρυσή ώρα", "Αποθήκευση καρτ ποστάλ", "Φωτισμός"],
    "tr": ["Gökyüzü önizlemesi", "İlginç gökyüzleri", "Ay", "Ay doğuşu", "Ay batışı", "Sonraki dolunay", "Altın saat", "Kartpostalı kaydet", "Aydınlanma"],
    "ru": ["Предпросмотр неба", "Необычное небо", "Луна", "Восход Луны", "Заход Луны", "Следующее полнолуние", "Золотой час", "Сохранить открытку", "Освещённость"],
    "uk": ["Перегляд неба", "Незвичайне небо", "Місяць", "Схід Місяця", "Захід Місяця", "Наступна повня", "Золота година", "Зберегти листівку", "Освітленість"],
    "ar": ["معاينة السماء", "سماء مميزة", "القمر", "شروق القمر", "غروب القمر", "البدر القادم", "الساعة الذهبية", "حفظ البطاقة البريدية", "الإضاءة"],
    "he": ["תצוגה מקדימה של השמיים", "שמיים מיוחדים", "ירח", "זריחת הירח", "שקיעת הירח", "הירח המלא הבא", "שעת הזהב", "שמירת גלויה", "תאורה"],
    "hi": ["आकाश का पूर्वावलोकन", "मनमोहक आकाश", "चंद्रमा", "चंद्रोदय", "चंद्रास्त", "अगली पूर्णिमा", "सुनहरा समय", "पोस्टकार्ड सहेजें", "प्रकाशित भाग"],
    "th": ["ดูตัวอย่างท้องฟ้า", "ท้องฟ้าที่น่าสนใจ", "ดวงจันทร์", "ดวงจันทร์ขึ้น", "ดวงจันทร์ตก", "พระจันทร์เต็มดวงครั้งถัดไป", "ช่วงแสงสีทอง", "บันทึกโปสการ์ด", "ส่วนสว่าง"],
    "vi": ["Xem trước bầu trời", "Bầu trời ấn tượng", "Mặt Trăng", "Trăng mọc", "Trăng lặn", "Trăng tròn tiếp theo", "Giờ vàng", "Lưu bưu thiếp", "Độ chiếu sáng"],
    "id": ["Pratinjau langit", "Langit menarik", "Bulan", "Bulan terbit", "Bulan terbenam", "Purnama berikutnya", "Jam keemasan", "Simpan kartu pos", "Pencahayaan"],
    "ja": ["空のプレビュー", "注目の空", "月", "月の出", "月の入り", "次の満月", "ゴールデンアワー", "ポストカードを保存", "輝面率"],
    "ko": ["하늘 미리보기", "특별한 하늘", "달", "월출", "월몰", "다음 보름달", "골든 아워", "엽서 저장", "조명 비율"],
    "zh": ["天空预览", "精彩天空", "月亮", "月出", "月落", "下次满月", "黄金时刻", "保存明信片", "照明比例"],
    "zh-TW": ["天空預覽", "精彩天空", "月亮", "月出", "月落", "下次滿月", "黃金時刻", "儲存明信片", "照明比例"],
  };
  const keys = ['later','mapGestureTouch','mapGestureDesktop','appUpdates','checkUpdates','checkingUpdates','upToDate','checkUpdateFailed'];
  const copy = {
    en:['Later','Touch and hold the map to view or save a place.','Right-click a place, or press Enter on the map, for place actions.','App updates','Check for updates','Checking for updates…','duskline is up to date','Could not check for updates. Try again.'],
    es:['Más tarde','Mantén pulsado el mapa para ver o guardar un lugar.','Haz clic derecho en un lugar o pulsa Intro en el mapa para ver sus opciones.','Actualizaciones de la app','Buscar actualizaciones','Buscando actualizaciones…','duskline está actualizado','No se pudieron buscar actualizaciones. Inténtalo de nuevo.'],
    fr:['Plus tard','Appuyez longuement sur la carte pour consulter ou enregistrer un lieu.','Faites un clic droit sur un lieu ou appuyez sur Entrée sur la carte pour afficher ses actions.','Mises à jour de l’application','Rechercher des mises à jour','Recherche de mises à jour…','duskline est à jour','Impossible de rechercher des mises à jour. Réessayez.'],
    de:['Später','Halte die Karte gedrückt, um einen Ort anzusehen oder zu speichern.','Klicke mit der rechten Maustaste auf einen Ort oder drücke auf der Karte die Eingabetaste, um Ortsaktionen zu öffnen.','App-Updates','Nach Updates suchen','Updates werden gesucht…','duskline ist auf dem neuesten Stand','Updates konnten nicht gesucht werden. Versuche es erneut.'],
    it:['Più tardi','Tieni premuto sulla mappa per visualizzare o salvare un luogo.','Fai clic destro su un luogo o premi Invio sulla mappa per aprire le azioni disponibili.','Aggiornamenti dell’app','Cerca aggiornamenti','Ricerca aggiornamenti…','duskline è aggiornato','Impossibile cercare aggiornamenti. Riprova.'],
    'pt-BR':['Mais tarde','Toque e segure no mapa para ver ou salvar um local.','Clique com o botão direito em um local ou pressione Enter no mapa para ver as opções.','Atualizações do app','Buscar atualizações','Buscando atualizações…','duskline está atualizado','Não foi possível buscar atualizações. Tente novamente.'],
    'pt-PT':['Mais tarde','Toque sem soltar no mapa para ver ou guardar um local.','Clique com o botão direito num local ou prima Enter no mapa para ver as opções.','Atualizações da aplicação','Procurar atualizações','A procurar atualizações…','duskline está atualizado','Não foi possível procurar atualizações. Tente novamente.'],
    nl:['Later','Houd de kaart ingedrukt om een plaats te bekijken of op te slaan.','Klik met de rechtermuisknop op een plaats of druk op Enter op de kaart voor plaatsacties.','App-updates','Zoeken naar updates','Zoeken naar updates…','duskline is bijgewerkt','Kon niet naar updates zoeken. Probeer het opnieuw.'],
    da:['Senere','Tryk og hold på kortet for at se eller gemme et sted.','Højreklik på et sted, eller tryk på Enter på kortet for at se stedets handlinger.','Appopdateringer','Søg efter opdateringer','Søger efter opdateringer…','duskline er opdateret','Kunne ikke søge efter opdateringer. Prøv igen.'],
    sv:['Senare','Tryck och håll på kartan för att visa eller spara en plats.','Högerklicka på en plats eller tryck på Enter på kartan för att visa platsåtgärder.','Appuppdateringar','Sök efter uppdateringar','Söker efter uppdateringar…','duskline är uppdaterad','Det gick inte att söka efter uppdateringar. Försök igen.'],
    nb:['Senere','Trykk og hold på kartet for å se eller lagre et sted.','Høyreklikk på et sted, eller trykk Enter på kartet for å vise stedets handlinger.','Appoppdateringer','Se etter oppdateringer','Ser etter oppdateringer…','duskline er oppdatert','Kunne ikke se etter oppdateringer. Prøv igjen.'],
    fi:['Myöhemmin','Paina karttaa pitkään nähdäksesi tai tallentaaksesi paikan.','Napsauta paikkaa hiiren oikealla painikkeella tai paina kartalla Enter avataksesi paikan toiminnot.','Sovelluksen päivitykset','Tarkista päivitykset','Tarkistetaan päivityksiä…','duskline on ajan tasalla','Päivityksiä ei voitu tarkistaa. Yritä uudelleen.'],
    pl:['Później','Przytrzymaj palec na mapie, aby wyświetlić lub zapisać miejsce.','Kliknij miejsce prawym przyciskiem myszy lub naciśnij Enter na mapie, aby otworzyć opcje miejsca.','Aktualizacje aplikacji','Sprawdź aktualizacje','Sprawdzanie aktualizacji…','duskline jest aktualny','Nie udało się sprawdzić aktualizacji. Spróbuj ponownie.'],
    cs:['Později','Podržením prstu na mapě zobrazíte nebo uložíte místo.','Klikněte na místo pravým tlačítkem nebo na mapě stiskněte Enter pro nabídku akcí.','Aktualizace aplikace','Vyhledat aktualizace','Vyhledávání aktualizací…','duskline je aktuální','Aktualizace se nepodařilo vyhledat. Zkuste to znovu.'],
    hu:['Később','Tartsd lenyomva a térképet egy hely megtekintéséhez vagy mentéséhez.','Kattints jobb gombbal egy helyre, vagy nyomd meg az Entert a térképen a hely műveleteihez.','Alkalmazásfrissítések','Frissítések keresése','Frissítések keresése…','A duskline naprakész','Nem sikerült ellenőrizni a frissítéseket. Próbáld újra.'],
    ro:['Mai târziu','Ține apăsat pe hartă pentru a vedea sau salva un loc.','Fă clic dreapta pe un loc sau apasă Enter pe hartă pentru acțiunile disponibile.','Actualizări ale aplicației','Caută actualizări','Se caută actualizări…','duskline este actualizat','Nu s-au putut căuta actualizări. Încearcă din nou.'],
    el:['Αργότερα','Πατήστε παρατεταμένα τον χάρτη για να δείτε ή να αποθηκεύσετε ένα μέρος.','Κάντε δεξί κλικ σε ένα μέρος ή πατήστε Enter στον χάρτη για τις διαθέσιμες ενέργειες.','Ενημερώσεις εφαρμογής','Έλεγχος ενημερώσεων','Έλεγχος για ενημερώσεις…','Το duskline είναι ενημερωμένο','Δεν ήταν δυνατός ο έλεγχος ενημερώσεων. Δοκιμάστε ξανά.'],
    tr:['Daha sonra','Bir yeri görüntülemek veya kaydetmek için haritaya basılı tutun.','Yer işlemleri için bir yere sağ tıklayın veya harita üzerinde Enter tuşuna basın.','Uygulama güncellemeleri','Güncellemeleri denetle','Güncellemeler denetleniyor…','duskline güncel','Güncellemeler denetlenemedi. Tekrar deneyin.'],
    ru:['Позже','Нажмите и удерживайте карту, чтобы посмотреть или сохранить место.','Щёлкните место правой кнопкой мыши или нажмите Enter на карте, чтобы открыть действия.','Обновления приложения','Проверить обновления','Проверка обновлений…','duskline обновлён','Не удалось проверить обновления. Попробуйте ещё раз.'],
    uk:['Пізніше','Натисніть і утримуйте карту, щоб переглянути або зберегти місце.','Клацніть місце правою кнопкою миші або натисніть Enter на карті, щоб відкрити дії.','Оновлення застосунку','Перевірити оновлення','Перевірка оновлень…','duskline оновлено','Не вдалося перевірити оновлення. Спробуйте ще раз.'],
    ar:['لاحقًا','المس الخريطة مطولًا لعرض مكان أو حفظه.','انقر بزر الفأرة الأيمن على مكان، أو اضغط Enter على الخريطة لعرض الإجراءات.','تحديثات التطبيق','التحقق من التحديثات','جارٍ التحقق من التحديثات…','duskline محدّث','تعذّر التحقق من التحديثات. حاول مجددًا.'],
    he:['מאוחר יותר','יש ללחוץ לחיצה ממושכת על המפה כדי להציג או לשמור מקום.','יש ללחוץ לחיצה ימנית על מקום, או להקיש Enter במפה, כדי להציג פעולות.','עדכוני היישום','בדיקת עדכונים','מתבצעת בדיקת עדכונים…','duskline מעודכן','לא ניתן לבדוק עדכונים. יש לנסות שוב.'],
    hi:['बाद में','किसी जगह को देखने या सहेजने के लिए मानचित्र को दबाकर रखें।','जगह के विकल्पों के लिए उस पर राइट-क्लिक करें या मानचित्र पर Enter दबाएँ।','ऐप अपडेट','अपडेट जाँचें','अपडेट जाँचे जा रहे हैं…','duskline अप टू डेट है','अपडेट की जाँच नहीं हो सकी। फिर कोशिश करें।'],
    th:['ภายหลัง','แตะแผนที่ค้างไว้เพื่อดูหรือบันทึกสถานที่','คลิกขวาที่สถานที่หรือกด Enter บนแผนที่เพื่อดูตัวเลือก','การอัปเดตแอป','ตรวจหาการอัปเดต','กำลังตรวจหาการอัปเดต…','duskline เป็นเวอร์ชันล่าสุดแล้ว','ตรวจหาการอัปเดตไม่ได้ โปรดลองอีกครั้ง'],
    vi:['Để sau','Chạm và giữ bản đồ để xem hoặc lưu một địa điểm.','Nhấp chuột phải vào địa điểm hoặc nhấn Enter trên bản đồ để mở các thao tác.','Cập nhật ứng dụng','Kiểm tra bản cập nhật','Đang kiểm tra bản cập nhật…','duskline đã được cập nhật','Không thể kiểm tra bản cập nhật. Hãy thử lại.'],
    id:['Nanti','Sentuh dan tahan peta untuk melihat atau menyimpan tempat.','Klik kanan suatu tempat atau tekan Enter pada peta untuk membuka tindakan tempat.','Pembaruan aplikasi','Periksa pembaruan','Memeriksa pembaruan…','duskline sudah terbaru','Tidak dapat memeriksa pembaruan. Coba lagi.'],
    ja:['後で','地図を長押しすると、場所の天気を確認したり保存したりできます。','場所を右クリックするか、地図上で Enter キーを押すと操作メニューが開きます。','アプリの更新','更新を確認','更新を確認しています…','duskline は最新です','更新を確認できませんでした。もう一度お試しください。'],
    ko:['나중에','지도를 길게 누르면 장소를 확인하거나 저장할 수 있습니다.','장소를 마우스 오른쪽 버튼으로 클릭하거나 지도에서 Enter를 눌러 장소 작업을 여세요.','앱 업데이트','업데이트 확인','업데이트 확인 중…','duskline이 최신 버전입니다','업데이트를 확인하지 못했습니다. 다시 시도해 주세요.'],
    zh:['稍后','长按地图以查看或保存地点。','右键点击地点，或在地图上按 Enter 键打开地点操作。','应用更新','检查更新','正在检查更新…','duskline 已是最新版本','无法检查更新，请重试。'],
    'zh-TW':['稍後','長按地圖以查看或儲存地點。','在地點上按滑鼠右鍵，或在地圖上按 Enter 鍵開啟地點操作。','應用程式更新','檢查更新','正在檢查更新…','duskline 已是最新版本','無法檢查更新，請重試。']
  };
  const alertErrors = {
    en:'Could not check public alerts',es:'No se pudieron consultar las alertas públicas',fr:'Impossible de consulter les alertes publiques',de:'Öffentliche Warnungen konnten nicht geprüft werden',it:'Impossibile controllare gli avvisi pubblici',
    'pt-BR':'Não foi possível consultar os alertas públicos','pt-PT':'Não foi possível consultar os alertas públicos',nl:'Kon openbare waarschuwingen niet controleren',da:'Kunne ikke kontrollere offentlige varsler',sv:'Det gick inte att kontrollera offentliga varningar',nb:'Kunne ikke sjekke offentlige varsler',fi:'Viranomaisvaroituksia ei voitu tarkistaa',pl:'Nie udało się sprawdzić ostrzeżeń publicznych',cs:'Veřejné výstrahy se nepodařilo ověřit',hu:'Nem sikerült ellenőrizni a nyilvános riasztásokat',ro:'Alertele publice nu au putut fi verificate',el:'Δεν ήταν δυνατός ο έλεγχος δημόσιων προειδοποιήσεων',tr:'Resmî uyarılar denetlenemedi',ru:'Не удалось проверить официальные предупреждения',uk:'Не вдалося перевірити офіційні попередження',ar:'تعذّر التحقق من التنبيهات العامة',he:'לא ניתן לבדוק התרעות ציבוריות',hi:'सार्वजनिक चेतावनियों की जाँच नहीं हो सकी',th:'ตรวจสอบประกาศเตือนสาธารณะไม่ได้',vi:'Không thể kiểm tra cảnh báo công cộng',id:'Tidak dapat memeriksa peringatan publik',ja:'公的な警報を確認できませんでした',ko:'공공 경보를 확인하지 못했습니다',zh:'无法查询公共预警','zh-TW':'無法查詢公共警報'
  };
  for (const [code,values] of Object.entries(copy)) {
    const dict = (global.I18N || (global.I18N={}))[code] || (global.I18N[code]={});
    keys.forEach((key,index)=>{ dict['weather.'+key]=values[index]; });
    skyKeys.forEach((key,index) => { dict['weather.' + key] = sky[code][index]; });
    dict['weather.alertsUnavailable']=alertErrors[code];
  }
})(window);
