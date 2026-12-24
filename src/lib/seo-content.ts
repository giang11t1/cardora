export type EditorialSection = { heading: string; paragraphs: string[]; points?: string[] };
export type SeoLanding = {
  slug: string; title: string; description: string; heading: string; intro: string;
  sections: EditorialSection[]; templates: string[]; articles: string[];
};

export const seoLandings: SeoLanding[] = [
  {
    slug: "thiep-cuoi-online", title: "Thiệp cưới online – Tự tạo lời mời cho ngày chung đôi",
    description: "Tạo thiệp cưới online với mẫu truyền thống, tối giản và sang trọng. Chỉnh ảnh, lịch cưới, bản đồ; thử miễn phí và chọn gói xuất bản từ 129.000đ.",
    heading: "Thiệp cưới online, một lời mời mang dấu ấn của hai bạn.",
    intro: "Một đường dẫn thay cho nhiều trang thông tin rời rạc: khách mời xem ảnh, ngày cưới, lịch trình và địa điểm trên điện thoại. Cardora giúp bạn tự tạo thiệp cưới online từ thiết kế có sẵn, không cần viết mã.",
    sections: [
      { heading: "Chọn phong cách trước khi chọn từng chi tiết", paragraphs: ["Hỷ Sự dành cho lời mời đậm nét truyền thống Việt. Dear Love giữ bố cục nhẹ nhàng và tối giản. The Eternity và The Vow phù hợp khi bạn muốn một câu chuyện cưới sang trọng, giàu hình ảnh.", "Mở demo để xem cả trang bìa lẫn phần lịch cưới, album và thông tin buổi lễ. Một mẫu đẹp cần dễ đọc với người thân, không chỉ hợp với ảnh của hai bạn."] },
      { heading: "Tạo thiệp cưới online theo ba bước", paragraphs: ["Chọn mẫu và thử trình chỉnh sửa. Thay tên, ảnh, ngày giờ, địa chỉ; bật những phần thực sự cần dùng. Kiểm tra thiệp trên màn hình điện thoại trước khi lưu.", "Khi sẵn sàng, đăng nhập, chọn gói phù hợp và thanh toán qua payOS để xuất bản. Chỉ gửi đường dẫn thiệp đã xuất bản cho khách; đường dẫn editor hoặc demo không thay thế bản công khai."] },
      { heading: "Tùy chỉnh nội dung, không đánh đổi sự rõ ràng", paragraphs: ["Bạn có thể chỉnh kiểu chữ, màu sắc, ảnh, vị trí chữ trên trang bìa và các phần hiển thị. Lịch cưới, ngày âm khi bật, bản đồ, câu chuyện tình yêu và album giúp khách có đủ thông tin trong một nơi.", "Nhạc nền có trong Basic. RSVP và quản lý khách mời cần Premium trở lên; xuất bản song ngữ Anh – Việt cần Luxury. Chọn tính năng theo khách mời và nhu cầu, thay vì bật mọi hiệu ứng."] },
    ], templates: ["hy-su", "dear-love", "the-eternity", "the-vow"],
    articles: ["cach-tao-thiep-cuoi-online", "thiep-cuoi-online-la-gi", "phong-cach-thiep-cuoi-online"],
  },
  {
    slug: "thiep-cuoi-song-ngu", title: "Thiệp cưới online song ngữ Anh – Việt",
    description: "Chuẩn bị thiệp cưới online song ngữ Anh – Việt với Cardora Luxury. Kiểm tra tên, lịch trình, địa chỉ và trải nghiệm đổi ngôn ngữ trước khi gửi.",
    heading: "Thiệp cưới online song ngữ, để khách gần xa cùng hiểu lời mời.",
    intro: "Khi đám cưới có khách nói tiếng Việt và tiếng Anh, một thiệp có lựa chọn ngôn ngữ giúp hai nhóm khách theo dõi cùng lịch trình. Cardora hỗ trợ xuất bản song ngữ Anh – Việt trong gói Luxury.",
    sections: [
      { heading: "Phân biệt ngôn ngữ website và ngôn ngữ thiệp", paragraphs: ["Nút VI / EN trên website giúp bạn sử dụng Cardora bằng ngôn ngữ phù hợp. Đây không phải thao tác tự động nâng cấp bản xuất bản thành thiệp song ngữ.", "Để gửi một thiệp có lựa chọn tiếng Việt và tiếng Anh cho khách, xem thử song ngữ trong editor và chọn tùy chọn xuất bản song ngữ với gói Luxury."] },
      { heading: "Tên riêng và câu chuyện cần được kiểm tra riêng", paragraphs: ["Các nhãn mặc định có bản dịch, nhưng đừng xem đó là dịch vụ dịch tự động mọi câu chuyện bạn tự viết. Đọc lại nội dung tùy chỉnh trong cả hai chế độ và dùng câu ngắn, rõ ý.", "Giữ tên cô dâu, chú rể và địa điểm nhất quán. Ghi địa chỉ đủ để tìm trên bản đồ; với khách quốc tế, bổ sung hướng dẫn di chuyển vào nội dung bạn có thể chỉnh thay vì chỉ viết tên địa phương."] },
      { heading: "Kiểm tra hai ngôn ngữ trên điện thoại", paragraphs: ["Tiếng Anh có thể dài hơn tiếng Việt ở nhãn hoặc tiêu đề. Xem lại tên dài, giờ lễ và lời mời trong cả hai ngôn ngữ để tránh xuống dòng khó đọc.", "The Eternity, Dear Love và Moonlit Garden là những lựa chọn để bắt đầu. Phong cách mẫu không thay đổi điều kiện gói: tính năng song ngữ của bản xuất bản vẫn cần Luxury."] },
    ], templates: ["the-eternity", "dear-love", "moonlit-garden"], articles: ["thiep-cuoi-song-ngu-anh-viet", "cach-gui-thiep-cuoi-online"],
  },
  {
    slug: "thiep-cuoi-online-co-nhac", title: "Thiệp cưới online có nhạc – Chọn giai điệu cho lời mời",
    description: "Tạo thiệp cưới online có nhạc nền từ gói Basic. Chọn nhạc trong editor, xem thử trên điện thoại và để khách chủ động điều khiển âm thanh.",
    heading: "Thiệp cưới online có nhạc, nhẹ nhàng từ lần mở đầu tiên.",
    intro: "Nhạc nền thêm cảm xúc cho ảnh và câu chuyện, nhưng thông tin buổi lễ vẫn cần dễ đọc khi âm thanh tắt. Cardora hỗ trợ nhạc nền từ gói Basic; khách có thể dùng nút điều khiển nhạc trên thiệp.",
    sections: [
      { heading: "Chọn nhạc phù hợp với nhịp của thiệp", paragraphs: ["Dùng phần nhạc nền trong editor để chọn bản nhạc từ thư viện hiện có và nghe thử. Nhạc nên đồng điệu với bố cục: một mẫu thư tay có thể hợp giai điệu nhẹ, còn Our Film phù hợp với cách kể chuyện bằng hình ảnh.", "Không cần bật nhạc thật lớn hoặc kết hợp nhiều hiệu ứng để lời mời trở nên đáng nhớ. Chỉ dùng nội dung âm thanh mà bạn có quyền sử dụng."] },
      { heading: "Không hứa tự phát nhạc trên mọi điện thoại", paragraphs: ["Trình duyệt có thể chặn âm thanh trước khi người xem tương tác. Vì vậy, hãy thử mở thiệp như một khách mời và kiểm tra nút phát hoặc tạm dừng, thay vì coi việc tự phát là điều chắc chắn.", "Khách có thể mở thiệp ở nơi làm việc hoặc đang di chuyển. Một lời mời tốt vẫn đầy đủ tên, ngày giờ, địa chỉ và hướng dẫn khi không bật âm thanh."] },
      { heading: "Kiểm tra trước khi chia sẻ", paragraphs: ["Xem thử trên điện thoại, mở thiệp và thao tác nút nhạc. Nếu chưa nghe thấy âm thanh, kiểm tra bản nhạc đã chọn, trạng thái bật nhạc và quyền phát của trình duyệt.", "Nhạc nền không đồng nghĩa với RSVP hay song ngữ. Bạn có thể dùng Basic cho lời mời có nhạc; chọn Premium khi cần nhận phản hồi khách mời và Luxury khi cần song ngữ."] },
    ], templates: ["our-film", "love-letter", "amour"], articles: ["cach-tao-thiep-cuoi-online", "phong-cach-thiep-cuoi-online"],
  },
  {
    slug: "thiep-cuoi-online-rsvp", title: "Thiệp cưới online có xác nhận tham dự – RSVP và khách mời",
    description: "Dùng thiệp cưới online RSVP để nhận xác nhận tham dự, số người đi cùng và phản hồi theo buổi lễ. Cardora hỗ trợ từ Premium, có quản lý và xuất danh sách.",
    heading: "Thiệp cưới online có xác nhận tham dự, để chuẩn bị ngày vui chủ động hơn.",
    intro: "RSVP là lời hồi đáp khách có đến hay không. Với thiệp đã xuất bản và gói Premium hoặc Luxury, Cardora giúp bạn nhận phản hồi trên thiệp và xem trong phần quản lý khách mời.",
    sections: [
      { heading: "Hỏi đúng thông tin cần cho buổi lễ", paragraphs: ["Bật phần xác nhận tham dự, kiểm tra hạn phản hồi và số người tối đa. Khách có thể nhập tên, chọn tham dự hoặc không và cung cấp số người đi cùng theo cấu hình thiệp.", "Nếu thiệp có nhiều sự kiện, kiểm tra lựa chọn buổi lễ trong form. Một phản hồi rõ ràng giúp bạn phân biệt khách dự lễ và khách dự tiệc, thay vì tự suy đoán từ tin nhắn."] },
      { heading: "Bản demo không phải danh sách khách thật", paragraphs: ["Demo giúp thử biểu mẫu và có thể lưu dữ liệu minh họa trên trình duyệt. Để nhận phản hồi từ người khác, cần dùng đường dẫn thiệp đã xuất bản, còn hiệu lực, với RSVP được bật.", "Sau khi khách gửi, mở phần quản lý đúng bản xuất bản để xem và xuất danh sách. Không dùng bảng demo làm căn cứ đặt bàn cho đám cưới thật."] },
      { heading: "Theo dõi phản hồi, không tự động gửi lời nhắc", paragraphs: ["Cardora hỗ trợ quản lý và xuất danh sách phản hồi. Bạn vẫn nên liên hệ trực tiếp với khách chưa trả lời; không coi việc tạo thiệp là một hệ thống nhắn tin Zalo hoặc Messenger tự động.", "Đặt hạn phản hồi trước ngày chốt bàn. Kiểm tra lại khách đi cùng và phản hồi theo buổi lễ; chỉ chia sẻ danh sách cho người thực sự cần tham gia tổ chức."] },
    ], templates: ["the-vow", "the-eternity", "just-married"], articles: ["quan-ly-khach-moi-rsvp", "cach-gui-thiep-cuoi-online"],
  },
];

export type GuideArticle = {
  slug: string; title: string; description: string; intro: string;
  sections: EditorialSection[]; landing: string; templates: string[];
};

export const guideArticles: GuideArticle[] = [
  {
    slug: "cach-tao-thiep-cuoi-online", title: "Cách tạo thiệp cưới online đẹp và chuyên nghiệp",
    description: "Hướng dẫn chọn mẫu, chuẩn bị ảnh và nội dung, kiểm tra trên điện thoại rồi xuất bản thiệp cưới online bằng Cardora.",
    intro: "Một thiệp cưới chuyên nghiệp không cần nhiều hiệu ứng. Điều quan trọng là khách biết ai mời, đến đâu, lúc nào và cần phản hồi ra sao. Bạn có thể bắt đầu bằng một mẫu có sẵn rồi chỉnh từng phần theo thông tin của hai bạn.",
    sections: [
      { heading: "Chuẩn bị thông tin trước khi mở editor", paragraphs: ["Ghi lại tên đầy đủ của hai bạn, ngày giờ từng buổi lễ, tên địa điểm và địa chỉ cụ thể. Nếu có lễ nhà gái, nhà trai và tiệc chung, tách từng sự kiện để khách không nhầm thời gian.", "Chọn ảnh bìa có cả hai người, ảnh chân dung và một nhóm ảnh album cùng tông. Ưu tiên ảnh rõ mặt và còn khoảng trống cho chữ; không đặt tên lên vùng ảnh quá nhiều chi tiết."] },
      { heading: "Chọn mẫu theo cách khách sẽ đọc", paragraphs: ["Mở demo trên điện thoại trước khi quyết định. Hỷ Sự có nét truyền thống, Dear Love nhẹ nhàng, The Vow mang tinh thần tạp chí cưới. Xem toàn bộ thiệp, không chỉ trang bìa.", "Trong editor, thay tên và ảnh, chỉnh kiểu chữ, màu sắc, vị trí chữ trên bìa và các phần hiển thị. Giữ số kiểu chữ vừa phải; chữ trang trí nên dành cho tên hoặc tiêu đề ngắn, không dùng cho cả địa chỉ dài."] },
      { heading: "Kiểm tra nội dung như một khách mời", paragraphs: ["Đọc lại ngày dương và ngày âm nếu bật; thử liên kết bản đồ và xem địa chỉ có đủ chi tiết. Kiểm tra những phần không cần dùng đã được tắt, để thiệp không còn thông tin minh họa.", "Xem desktop và mobile, thử tên dài, nút nhạc và form RSVP nếu dự định dùng. Hãy phân biệt dữ liệu thử trong demo với phản hồi thật trên bản xuất bản."] },
      { heading: "Xuất bản rồi mới gửi đường dẫn", paragraphs: ["Bạn có thể thử thiết kế miễn phí. Khi sẵn sàng, đăng nhập, lưu thiệp và chọn gói phù hợp với mẫu, số ảnh và tính năng. Thanh toán qua payOS để xuất bản; kiểm tra trạng thái trước khi chia sẻ.", "Mở đường dẫn /w/ của thiệp như một khách mới. Kiểm tra ảnh xem trước, lịch cưới và thông tin liên hệ. Không gửi đường dẫn editor cho khách và không xem demo là bản thiệp đã xuất bản."] },
    ], landing: "thiep-cuoi-online", templates: ["hy-su", "dear-love", "the-vow"],
  },
  {
    slug: "thiep-cuoi-online-la-gi", title: "Thiệp cưới online là gì? Chi phí tạo thiệp cưới điện tử",
    description: "Phân biệt thiệp cưới dạng website với ảnh thiệp điện tử, hiểu chi phí Basic, Premium, Luxury và chọn quyền lợi phù hợp.",
    intro: "Thiệp cưới online là lời mời được xem qua một đường dẫn. Khác với một ảnh thiệp gửi trong tin nhắn, thiệp dạng website có thể trình bày nhiều phần như lịch trình, bản đồ, album và form phản hồi trong cùng một trang.",
    sections: [
      { heading: "Khi nào nên dùng thiệp dạng website?", paragraphs: ["Thiệp website hữu ích khi bạn có nhiều buổi lễ, khách ở xa hoặc muốn chia sẻ câu chuyện và album. Khách mở đường dẫn để xem trên điện thoại, thay vì tìm lại nhiều tin nhắn riêng.", "Bạn vẫn có thể kết hợp thiệp in cho người thân muốn nhận lời mời trực tiếp. Thiệp online không thay thế việc xác nhận địa chỉ, lịch trình và cách di chuyển với khách cần hỗ trợ."] },
      { heading: "Chi phí Cardora đến từ quyền lợi xuất bản", paragraphs: ["Basic hiện có giá 129.000đ, hiệu lực 90 ngày và tối đa 20 ảnh. Gói có mẫu cơ bản, nhạc nền, album, lịch cưới và bản đồ.", "Premium có giá 249.000đ, hiệu lực 365 ngày, tối đa 50 ảnh; bổ sung mẫu cao cấp, RSVP và quản lý khách mời, QR mừng cưới và ẩn dấu Cardora. Luxury có giá 349.000đ, hiệu lực 3 năm, tối đa 100 ảnh và quyền lợi song ngữ Anh – Việt.", "Giá gói là thanh toán một lần, không tự động gia hạn. Một số mẫu hoặc tính năng cần gói cao hơn; xem bảng giá và thông tin mẫu tại thời điểm thanh toán."] },
      { heading: "Thử miễn phí và xuất bản là hai việc khác nhau", paragraphs: ["Bạn có thể mở demo và thử editor trước khi trả tiền. Bản demo không phải website riêng đã xuất bản và không dùng để nhận phản hồi khách thật từ nhiều thiết bị.", "Khi xuất bản, bạn cần đăng nhập và thanh toán theo gói. Kiểm tra thời hạn của thiệp so với ngày cưới; đừng mua chỉ dựa trên số ảnh nếu bạn cần RSVP hoặc song ngữ."] },
      { heading: "Chọn gói từ nhu cầu, không từ số hiệu ứng", paragraphs: ["Nếu chỉ cần lời mời, nhạc và bản đồ, xem Basic cùng những mẫu đủ điều kiện. Nếu cần chốt số khách, bắt đầu từ Premium. Với khách Việt và quốc tế, kiểm tra Luxury và chế độ song ngữ.", "Chuẩn bị danh sách phần thực sự cần dùng, rồi so sánh với quyền lợi hiện tại trên trang bảng giá. Giữ lại bản lưu ảnh và nội dung của bạn để chủ động khi thiệp hết thời hạn."] },
    ], landing: "thiep-cuoi-online", templates: ["hy-su", "the-eternity"],
  },
  {
    slug: "cach-gui-thiep-cuoi-online", title: "Cách gửi thiệp cưới online qua Zalo và Messenger",
    description: "Chuẩn bị đường dẫn thiệp đã xuất bản, lời nhắn riêng và kiểm tra ảnh xem trước khi gửi thiệp cưới online qua Zalo hoặc Messenger.",
    intro: "Gửi thiệp online không chỉ là dán một đường dẫn. Một lời nhắn ngắn, xưng hô đúng và thông tin rõ ràng giúp khách hiểu đây là lời mời dành cho họ, không phải tin nhắn gửi hàng loạt.",
    sections: [
      { heading: "Dùng đúng đường dẫn thiệp đã xuất bản", paragraphs: ["Mở thiệp của bạn, kiểm tra trạng thái xuất bản và sao chép đường dẫn công khai. Đường dẫn thiệp Cardora có dạng https://cardora.vn/w/…; không gửi URL editor hoặc demo cho khách thật.", "Mở lại link trong một phiên xem mới để kiểm tra ảnh, tên hai bạn, ngày cưới và địa điểm. Nếu tạo lời chào theo tên khách, kiểm tra đúng tên trước khi gửi."] },
      { heading: "Viết lời nhắn có người gửi và mục đích rõ ràng", paragraphs: ["Bạn có thể dùng cấu trúc: lời chào, tên hai bạn, lời mời, ngày buổi lễ, đường dẫn và đề nghị phản hồi. Chỉnh cách xưng hô với từng người; không để tên hư cấu từ bản demo trong lời nhắn.", "Ví dụ nội dung để tự thay thông tin: “Chúng mình gửi bạn lời mời dự ngày cưới. Thông tin buổi lễ ở đường dẫn bên dưới. Bạn phản hồi giúp chúng mình trước ngày chốt khách nhé.” Không cần lặp lại mọi chi tiết đã có trên thiệp."] },
      { heading: "Kiểm tra ảnh xem trước, nhưng không phụ thuộc hoàn toàn vào nó", paragraphs: ["Cardora tạo ảnh chia sẻ từ nội dung và ảnh bìa thiệp. Zalo hoặc Messenger có thể lưu ảnh xem trước cũ; sau khi cập nhật, kiểm tra lại link trước khi gửi rộng rãi.", "Nếu ảnh xem trước chưa thay đổi, mở trực tiếp thiệp để xác nhận nội dung thật. Thêm ngày giờ vào lời nhắn để khách vẫn hiểu lời mời khi ứng dụng không hiển thị ảnh."] },
      { heading: "Gửi thủ công và tôn trọng thông tin khách mời", paragraphs: ["Bạn chủ động gửi qua tài khoản Zalo hoặc Messenger của mình. Việc tạo link trong Cardora không đồng nghĩa với gửi tin nhắn tự động hoặc đảm bảo khách đã đọc.", "Tên khách trong đường dẫn có thể được người nhận chuyển tiếp. Không đưa thông tin nhạy cảm vào URL và tránh đăng công khai danh sách khách. Theo dõi RSVP nếu có, rồi liên hệ riêng với người chưa trả lời."] },
    ], landing: "thiep-cuoi-online-rsvp", templates: ["dear-love", "the-vow"],
  },
  {
    slug: "thiep-cuoi-song-ngu-anh-viet", title: "Cách tạo thiệp cưới online song ngữ Anh Việt",
    description: "Hướng dẫn chuẩn bị nội dung tiếng Việt và tiếng Anh, xem thử song ngữ và chọn Cardora Luxury để xuất bản thiệp cho khách quốc tế.",
    intro: "Một thiệp song ngữ cần nhất quán về thông tin, không chỉ có hai nút chọn ngôn ngữ. Khách nói tiếng Anh và tiếng Việt cần hiểu cùng địa điểm, giờ buổi lễ và cách phản hồi.",
    sections: [
      { heading: "Chuẩn bị một bản thông tin thống nhất", paragraphs: ["Ghi tên hai bạn, tên địa điểm, ngày giờ và từng sự kiện vào một bản nội dung gốc. Giữ tên riêng nhất quán; địa chỉ cần đủ để tìm trên bản đồ, không dịch tùy ý tên cơ sở.", "Với khách từ nước ngoài, dùng câu ngắn và dễ hiểu. Giải thích buổi nào là lễ và buổi nào là tiệc; tránh cách viết giờ hoặc tên ngày khiến người đọc phải suy đoán."] },
      { heading: "Đổi ngôn ngữ giao diện không phải bật song ngữ xuất bản", paragraphs: ["VI / EN trên website thay ngôn ngữ ứng dụng. Trong editor, xem thử chế độ song ngữ và kiểm tra lựa chọn xuất bản song ngữ; tính năng này thuộc gói Luxury.", "Các nhãn mặc định được hỗ trợ tiếng Việt và tiếng Anh. Nội dung riêng do bạn viết vẫn cần đọc lại; không dựa vào nút đổi ngôn ngữ để tự động dịch toàn bộ câu chuyện hoặc thông tin tùy chỉnh."] },
      { heading: "Xem lại bố cục ở cả hai chế độ", paragraphs: ["Mở preview trên mobile và desktop. Kiểm tra các tiêu đề, tên dài, form và lịch trình vì độ dài câu thay đổi giữa hai ngôn ngữ.", "Ưu tiên kiểu chữ có hỗ trợ dấu tiếng Việt và giữ đoạn mô tả vừa phải. Nếu một câu quá dài, rút gọn nội dung thay vì giảm cỡ chữ đến mức khó đọc."] },
      { heading: "Thử trải nghiệm khách trước khi gửi", paragraphs: ["Sau khi xuất bản Luxury với song ngữ được chọn, mở đường dẫn công khai và thử chuyển VI / EN. Kiểm tra cả tên, ngày giờ, bản đồ và form phản hồi nếu đã bật.", "Gửi thử cho một người đọc được tiếng Anh để kiểm tra sự rõ ràng. Không cần dùng hai đường dẫn thiệp khác nhau nếu một bản song ngữ đáp ứng đủ thông tin cho cả hai nhóm khách."] },
    ], landing: "thiep-cuoi-song-ngu", templates: ["the-eternity", "moonlit-garden"],
  },
  {
    slug: "quan-ly-khach-moi-rsvp", title: "Cách quản lý khách mời và xác nhận tham dự đám cưới",
    description: "Lập danh sách khách, cấu hình RSVP, kiểm tra phản hồi trên đúng bản xuất bản và xuất danh sách để chuẩn bị chỗ ngồi.",
    intro: "Danh sách khách và phản hồi tham dự phục vụ hai việc khác nhau: một bên là người bạn dự định mời, một bên là người đã xác nhận. Kết hợp cả hai giúp bạn chốt số lượng mà không bỏ sót người chưa trả lời.",
    sections: [
      { heading: "Tách khách dự kiến khỏi khách đã phản hồi", paragraphs: ["Lập danh sách theo gia đình hoặc nhóm bạn để kiểm tra cách xưng hô và số người dự kiến. Không coi một lời nhắn “đã gửi” là xác nhận tham dự.", "Với nhiều buổi lễ, đánh dấu ai được mời đến buổi nào. Điều này giúp bạn đọc phản hồi đúng ngữ cảnh và tránh cộng số khách của các sự kiện khác nhau thành một con số."] },
      { heading: "Cấu hình RSVP trước khi xuất bản", paragraphs: ["RSVP và quản lý khách mời thuộc Premium và Luxury. Bật phần RSVP, đặt hạn phản hồi và số người tối đa phù hợp với lời mời của bạn.", "Kiểm tra form trong preview: tên, lựa chọn có đến hay không, số người và lựa chọn buổi lễ khi có. Dữ liệu demo không thay thế phản hồi thật; khách cần dùng thiệp đã xuất bản còn hiệu lực."] },
      { heading: "Xem đúng bản xuất bản và xuất danh sách", paragraphs: ["Trong phần quản lý khách mời, mở đúng thiệp và đúng bản xuất bản. Đọc trạng thái tham dự và số người, rồi xuất danh sách để phối hợp với người sắp xếp bàn.", "Không tạo lại bản thiệp chỉ để sửa danh sách thủ công khi chưa hiểu dữ liệu thuộc bản xuất bản nào. Nếu có nhiều lần xuất bản, kiểm tra bộ lọc trước khi so sánh số lượng."] },
      { heading: "Chốt khách bằng đối chiếu, không chỉ bằng tổng số", paragraphs: ["Liên hệ riêng với người chưa phản hồi trước ngày chốt bàn. Xác nhận thêm người đi cùng hoặc những thay đổi sau hạn RSVP; Cardora không tự nhắn lời nhắc qua Zalo.", "Chỉ chia sẻ file khách mời cho người cần dùng, tránh đăng công khai. Giữ một bản danh sách đã chốt để đối chiếu và đừng để số liệu thử trong demo lẫn vào kế hoạch thật."] },
    ], landing: "thiep-cuoi-online-rsvp", templates: ["just-married", "the-vow"],
  },
  {
    slug: "phong-cach-thiep-cuoi-online", title: "Những phong cách thiệp cưới online đẹp và sang trọng",
    description: "So sánh phong cách truyền thống, tối giản, editorial và khu vườn trong bộ sưu tập Cardora để chọn thiệp cưới hợp ảnh và câu chuyện.",
    intro: "Một phong cách hợp với hai bạn thường bắt đầu từ ảnh, màu chủ đạo và cách kể chuyện. Thay vì chọn mẫu chỉ vì nhiều hiệu ứng, hãy xem nó có làm tên, ngày cưới và thông tin buổi lễ nổi bật hay không.",
    sections: [
      { heading: "Truyền thống: lời hỷ rõ ràng, màu sắc có ý nghĩa", paragraphs: ["Hỷ Sự dùng sắc son và tinh thần lễ cưới Việt, phù hợp khi bạn muốn lời mời gần gũi với gia đình. Ảnh và nội dung nên đồng điệu với tông ấm thay vì cạnh tranh với chi tiết trang trí.", "Giữ đầy đủ thông tin từng gia đình và buổi lễ. Dù chọn mẫu truyền thống, kiểm tra cỡ chữ và địa chỉ trên điện thoại vẫn quan trọng hơn thêm nhiều họa tiết."] },
      { heading: "Tối giản: để hình ảnh và lời mời có khoảng thở", paragraphs: ["Dear Love có cảm giác nhẹ như thư tay. Our Film thiên về cách kể chuyện bằng khung hình, còn Just Married gợi một hành trình ngày cưới.", "Chọn một nhóm ảnh cùng ánh sáng và bớt những đoạn mô tả dài. Tối giản không có nghĩa là bỏ thông tin cần thiết: ngày giờ, bản đồ và hướng dẫn phản hồi vẫn cần dễ tìm."] },
      { heading: "Sang trọng và editorial: kiểm soát nhịp chữ, ảnh", paragraphs: ["The Eternity kết hợp ảnh cưới với nét chữ lãng mạn và sắc vàng nhẹ. The Vow mang bố cục editorial, sắc burgundy và cảm giác bộ thiệp thiết kế riêng.", "Ảnh bìa nên có vùng đủ rõ cho tên. Không dùng quá nhiều kiểu chữ cùng lúc; tiêu đề serif và nội dung dễ đọc thường giúp tổng thể cân bằng hơn việc thêm hiệu ứng liên tục."] },
      { heading: "Lãng mạn như khu vườn: chọn ảnh cùng tông", paragraphs: ["Secret Garden và Moonlit Garden gợi không gian khu vườn; Amour và Love Letter phù hợp khi bạn thích nét hồng, thư tay và chi tiết mềm mại.", "Xem demo để chọn palette phù hợp với bộ ảnh. Sau đó kiểm tra điều kiện gói của mẫu và tính năng cần dùng. Phong cách đẹp không tự động bao gồm RSVP hoặc song ngữ ở mọi mức giá."] },
    ], landing: "thiep-cuoi-online", templates: ["hy-su", "dear-love", "the-eternity", "the-vow", "moonlit-garden"],
  },
];

export const seoPublicPaths = [
  ...seoLandings.map((page) => `/${page.slug}`),
  "/cam-nang", ...guideArticles.map((article) => `/cam-nang/${article.slug}`),
];
