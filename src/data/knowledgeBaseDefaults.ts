import { KnowledgeBaseEntry } from '../types';

export const AI_FAULT_CATEGORIES = [
  'Máy chiếu & Hiển thị',
  'Cáp kết nối (HDMI/VGA)',
  'Âm thanh / Micro',
  'Điều hòa & Thông gió',
  'Hệ thống Điện & Chiếu sáng',
  'Mạng / Wi-Fi',
  'Máy tính & Phần mềm',
  'Bàn ghế / Cơ sở vật chất',
  'Khác'
] as const;

export const DEFAULT_KNOWLEDGE_BASE_ENTRIES: Array<
  Omit<KnowledgeBaseEntry, 'id' | 'createdAt' | 'updatedAt'>
> = [
  {
    title: 'Máy chiếu không lên nguồn / tắt đột ngột',
    faultCategory: 'Máy chiếu & Hiển thị',
    deviceCategory: 'Máy chiếu',
    symptoms: 'Bấm remote hoặc nút nguồn máy chiếu không sáng đèn, quạt không quay hoặc tự ngắt báo đèn đỏ Temp/Lamp.',
    keywords: ['máy chiếu', 'không lên nguồn', 'tắt ngang', 'đèn đỏ', 'bóng đèn', 'projector', 'không bật được'],
    severityHint: 'high',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Kiểm tra ổ cắm nguồn trần và CB tổng trên bảng điện phòng học.\n2. Kiểm tra đèn báo Power/Lamp/Temp trên thân máy chiếu.\n3. Vệ sinh lưới lọc bụi nếu báo quá nhiệt, hoặc thay bóng đèn / nguồn cấp nếu đèn Lamp nhấp nháy đỏ.',
    sampleReport: 'Phòng A302 máy chiếu bật không lên nguồn, đèn báo đỏ nhấp nháy',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Cáp HDMI / VGA mất tín hiệu hoặc chập chờn',
    faultCategory: 'Cáp kết nối (HDMI/VGA)',
    deviceCategory: 'Máy chiếu',
    symptoms: 'Máy chiếu báo No Signal dù laptop đã cắm dây, màn hình nhấp nháy sọc màu hoặc gãy đầu jack HDMI/VGA.',
    keywords: ['hdmi', 'vga', 'no signal', 'không nhận cáp', 'không lên hình', 'mất tín hiệu', 'chập chờn', 'đứt dây'],
    severityHint: 'high',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Kiểm tra nguồn chọn Input (HDMI 1 / HDMI 2 / VGA) trên máy chiếu.\n2. Thử tổ hợp phím Windows + P (Duplicate) trên laptop.\n3. Kiểm tra đầu giắc cắm hộp âm bàn và thay thế dây cáp HDMI dự phòng nếu chân đồng bị cong/đứt ngầm.',
    sampleReport: 'Phòng D201 cắm dây HDMI vào laptop nhưng máy chiếu báo No Signal',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Micro giảng đường mất tiếng, hú rít hoặc hết pin',
    faultCategory: 'Âm thanh / Micro',
    deviceCategory: 'Micro không dây',
    symptoms: 'Micro không có tiếng ra loa, âm thanh bị rè ngắt quãng, hú rít chói tai hoặc đèn thu sóng không nhận.',
    keywords: ['micro', 'mic', 'âm thanh', 'loa', 'amply', 'mất tiếng', 'hú', 'rè', 'hết pin'],
    severityHint: 'high',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Thay pin AA mới cho tay micro và kiểm tra màn hình LCD hiển thị tần số.\n2. Bật công tắc bộ thu sóng và kiểm tra mức âm lượng Master trên amply.\n3. Kiểm tra dây jack 6ly/AV kết nối từ bộ thu xuống amply và chỉnh giảm Treble/Echo nếu bị hú.',
    sampleReport: 'Phòng H101 micro không dây bị rè và mất tiếng hoàn toàn khi giảng',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Điều hòa không mát, chảy nước hoặc báo lỗi dàn lạnh',
    faultCategory: 'Điều hòa & Thông gió',
    deviceCategory: 'Điều hòa nhiệt độ',
    symptoms: 'Máy lạnh chạy quạt gió nhưng không lạnh, dàn lạnh rỉ nước xuống sàn hoặc nhấp nháy đèn Timer.',
    keywords: ['điều hòa', 'điều hoà', 'máy lạnh', 'không mát', 'chảy nước', 'rỉ nước', 'nóng', 'remote'],
    severityHint: 'medium',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Kiểm tra CB điều hòa và chế độ Cool (24-25°C) trên remote.\n2. Kiểm tra ống thoát nước ngưng xem có bị nghẹt gây chảy nước không.\n3. Vệ sinh lưới lọc dàn lạnh, đo áp suất gas và kiểm tra tụ/block dàn nóng.',
    sampleReport: 'Phòng E204 điều hòa chảy nước xuống bục giảng và thổi gió nóng',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Sự cố điện lưới, ổ cắm, CB nhảy hoặc cháy đèn chiếu sáng',
    faultCategory: 'Hệ thống Điện & Chiếu sáng',
    deviceCategory: 'Đèn chiếu sáng linh hoạt',
    symptoms: 'Mất điện cục bộ ổ cắm bục giảng, nhảy CB liên tục, có mùi khét hoặc dãy đèn LED trần không sáng.',
    keywords: ['điện', 'ổ cắm', 'mất điện', 'nhảy cb', 'aptomat', 'bóng đèn', 'cháy', 'mùi khét', 'quạt trần'],
    severityHint: 'urgent',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Ngắt ngay CB nhánh khu vực có mùi khét hoặc chập điện để đảm bảo an toàn.\n2. Kiểm tra tải tiêu thụ và đo thông mạch ổ cắm bàn giáo viên.\n3. Thay ổ cắm, CB hoặc tăng phô/bóng đèn bị hỏng.',
    sampleReport: 'Phòng C105 ổ cắm bàn giáo viên tóe lửa và nhảy CB mất điện toàn phòng',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Mất kết nối mạng LAN / Wi-Fi giảng đường',
    faultCategory: 'Mạng / Wi-Fi',
    deviceCategory: 'Thiết bị Mạng',
    symptoms: 'Không truy cập được internet, Wi-Fi không cấp IP hoặc dây mạng LAN tại bục giảng mất đèn tín hiệu.',
    keywords: ['wifi', 'wi-fi', 'mạng', 'internet', 'lan', 'rớt mạng', 'không vào được mạng', 'switch', 'access point'],
    severityHint: 'medium',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Kiểm tra đèn nguồn và đèn uplink trên bộ phát Wi-Fi / Switch tầng.\n2. Thử bấm lại đầu hạt mạng RJ45 tại hộp kết nối bục giảng.\n3. Khởi động lại Access Point hoặc liên hệ bộ phận hạ tầng mạng kiểm tra VLAN.',
    sampleReport: 'Phòng B301 mất Wi-Fi toàn phòng, cắm dây mạng LAN bàn giảng viên không có tín hiệu',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Máy tính phòng thực hành không khởi động hoặc lỗi phần mềm',
    faultCategory: 'Máy tính & Phần mềm',
    deviceCategory: 'Máy tính',
    symptoms: 'PC không lên màn hình, treo logo Windows, thiếu phần mềm học tập hoặc lỗi chuột/bàn phím.',
    keywords: ['máy tính', 'pc', 'màn hình', 'không lên hình', 'chuột', 'bàn phím', 'phần mềm', 'treo máy', 'lab'],
    severityHint: 'medium',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Kiểm tra dây nguồn case, màn hình và cáp VGA/HDMI phía sau.\n2. Vệ sinh RAM hoặc kiểm tra nguồn PSU nếu quạt không quay.\n3. Khôi phục image chuẩn phòng Lab hoặc cài đặt bổ sung phần mềm theo yêu cầu giảng dạy.',
    sampleReport: 'Phòng Lab A401 máy số 12 bật nguồn không lên màn hình, quạt kêu to',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Hư hỏng bàn ghế, bục giảng, bảng viết hoặc màn chiếu cơ',
    faultCategory: 'Bàn ghế / Cơ sở vật chất',
    deviceCategory: 'Màn chiếu',
    symptoms: 'Màn chiếu kéo không xuống hoặc kẹt lò xo, ghế gãy mối hàn, mặt bàn bung ốc hoặc cửa sổ/cửa ra vào kẹt khóa.',
    keywords: ['bàn', 'ghế', 'màn chiếu', 'bục giảng', 'cửa', 'khóa', 'bảng', 'gãy', 'kẹt'],
    severityHint: 'low',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Kiểm tra vị trí hư hỏng và niêm phong tạm nếu có nguy cơ mất an toàn.\n2. Xiết lại bulong/ốc vít, thay ty màn chiếu hoặc hàn gia cố khung sắt bàn ghế.\n3. Bàn giao nghiệm thu lại cho bộ phận quản lý giảng đường.',
    sampleReport: 'Phòng F102 màn chiếu bị kẹt không kéo xuống được và có 2 ghế sinh viên gãy tựa',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Máy chiếu bị mờ bóng, sai màu, sọc hình hoặc lệch khung',
    faultCategory: 'Máy chiếu & Hiển thị',
    deviceCategory: 'Máy chiếu',
    symptoms: 'Hình chiếu lên bảng bị mờ tối khó đọc chữ, ám vàng/tím, xuất hiện điểm chấm trắng hoặc hình ảnh bị nghiêng lệch.',
    keywords: ['mờ', 'tối', 'sai màu', 'ám vàng', 'lệch khung', 'sọc hình', 'chấm trắng', 'bóng đèn máy chiếu'],
    severityHint: 'medium',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Kiểm tra thông số giờ đèn (Lamp Hours) trong menu cài đặt máy chiếu.\n2. Vệ sinh ống kính, chỉnh lại vòng Focus/Zoom và cân chỉnh Keystone trên thân máy.\n3. Kiểm tra chip DMD/LCD hoặc thay bóng đèn máy chiếu nếu đã vượt quá tuổi thọ định mức.',
    sampleReport: 'Phòng B203 máy chiếu hình ảnh rất mờ và bị ám màu vàng, sinh viên phía sau không nhìn rõ chữ',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Loa giảng đường / Amply mất tiếng một bên hoặc không lên nguồn',
    faultCategory: 'Âm thanh / Micro',
    deviceCategory: 'Loa / Amply',
    symptoms: 'Amply không sáng đèn nguồn, loa chỉ phát một bên hoặc phát ra tiếng ù nền dù đã tắt micro.',
    keywords: ['loa', 'amply', 'mất tiếng loa', 'rè loa', 'tiếng ù', 'dây loa', 'bộ khuếch đại'],
    severityHint: 'high',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Kiểm tra nguồn điện vào tủ âm thanh và cầu chì phía sau amply.\n2. Kiểm tra núm cân bằng Balance (L/R) và dây tín hiệu nối giữa đầu thu micro với amply.\n3. Kiểm tra tiếp xúc dây loa tại cọc đấu và đo trở kháng loa phòng học.',
    sampleReport: 'Phòng A205 bật tủ âm thanh nhưng amply không sáng đèn, loa giảng đường không có tiếng',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Quạt trần / Quạt thông gió không quay hoặc rung lắc kêu to',
    faultCategory: 'Điều hòa & Thông gió',
    deviceCategory: 'Quạt trần',
    symptoms: 'Quạt trần không chạy khi bật hộp số, quay rất chậm hoặc phát ra tiếng kêu cọt kẹt, rung lắc mạnh.',
    keywords: ['quạt', 'quạt trần', 'hộp số', 'quay chậm', 'rung lắc', 'kêu to', 'thông gió'],
    severityHint: 'medium',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Tắt ngay công tắc quạt nếu thấy rung lắc bất thường để đảm bảo an toàn cho sinh viên.\n2. Kiểm tra hộp số điều khiển tốc độ trên tường và đo tụ khởi động quạt.\n3. Siết chặt lại ty treo, ốc cánh quạt hoặc thay tụ điện 2uF–2.5uF nếu quạt quay yếu.',
    sampleReport: 'Phòng E301 hai quạt trần dãy giữa quay rất chậm và phát ra tiếng kêu cọt kẹt mạnh',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  },
  {
    title: 'Tivi / Màn hình tương tác thông minh mất cảm ứng hoặc không nhận tín hiệu',
    faultCategory: 'Máy chiếu & Hiển thị',
    deviceCategory: 'Tivi / Màn hình tương tác',
    symptoms: 'Màn hình thông minh không phản hồi thao tác chạm tay, treo hệ điều hành Android hoặc không nhận cổng Type-C/HDMI.',
    keywords: ['tivi', 'tv', 'màn hình tương tác', 'bảng thông minh', 'cảm ứng', 'type-c', 'không nhận cảm ứng'],
    severityHint: 'high',
    preferredTechnician: 'Trần Kỹ Thuật',
    solutionSteps:
      '1. Tắt nguồn cứng công tắc phía sau màn hình trong 30 giây rồi khởi động lại.\n2. Kiểm tra dây USB Touch nối từ màn hình tương tác sang máy tính bục giảng.\n3. Chuyển đúng nguồn đầu vào (HDMI / OPS / Android) và kiểm tra cáp kết nối.',
    sampleReport: 'Phòng H202 màn hình tương tác thông minh bật lên nhưng không nhận cảm ứng tay và báo lỗi OPS',
    isActive: true,
    usageCount: 0,
    createdBy: 'Hệ thống DUE'
  }
];

