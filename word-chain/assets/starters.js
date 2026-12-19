// Opening words: the app picks one at the start and after every lost life.
// Everyday words that are easy to follow. tools/build-dict.mjs checks that each
// one is in the dictionary and that plenty of words can follow it.
(function (root) {
  const STARTERS = {
    vi: [
      'học sinh', 'sinh viên', 'bạn bè', 'gia đình', 'nhà cửa', 'mặt trời', 'bầu trời', 'mùa xuân', 'thầy giáo',
      'cô giáo', 'bài hát', 'âm nhạc', 'bóng đá', 'thể thao', 'du lịch', 'biển cả', 'núi non', 'sông nước',
      'hoa hồng', 'nụ cười', 'giấc mơ', 'niềm vui', 'hạnh phúc', 'tình bạn', 'quê hương', 'đất nước',
      'nông thôn', 'cánh đồng', 'con đường', 'nước mắt', 'ánh sáng', 'buổi sáng', 'ngày mai', 'tương lai',
      'thời gian', 'cuộc sống', 'bác sĩ', 'kỹ sư', 'nhà văn', 'ca sĩ', 'họa sĩ', 'máy tính', 'cửa sổ',
      'mái nhà', 'vườn rau', 'trái cây', 'gió mùa', 'ngôi sao', 'mặt trăng', 'hành tinh', 'khoa học', 'lịch sử',
      'địa lý', 'toán học', 'văn học', 'ngôn ngữ', 'cổ tích', 'ước mơ', 'hy vọng', 'lời nói', 'màu sắc',
      'bữa ăn', 'món ăn', 'nước chanh', 'sinh nhật', 'lễ hội', 'pháo hoa', 'động vật', 'rừng xanh', 'hòa bình',
      'chiến thắng', 'thành công', 'kiến thức', 'thông minh', 'chăm chỉ', 'dễ thương', 'xinh đẹp', 'bình minh',
      'hoàng hôn', 'mây trắng', 'đồng hồ', 'chìa khóa', 'áo dài', 'tàu hỏa', 'máy bay', 'sân bay', 'bến xe',
      'nhà hàng', 'siêu thị', 'bệnh viện', 'trường học', 'thư viện', 'công viên', 'trò chơi', 'đồ chơi',
      'bạn thân', 'người yêu', 'anh hùng', 'bí mật', 'tin tức', 'báo chí', 'ngôi nhà', 'mảnh đất', 'con người',
      'vườn hoa', 'du học', 'tấm lòng', 'mối tình', 'ngã ba', 'ngã tư', 'lối đi', 'cuộc thi', 'đi chơi',
      'giờ ăn', 'bài ca', 'ngày hội', 'cơ hội', 'bãi biển', 'chân trời', 'bàn tay', 'trái đất', 'tấm gương',
      'lớp học', 'học tập', 'tập thể', 'bàn ăn', 'con sông', 'câu hỏi', 'trả lời', 'con số', 'điểm số',
      'tàu thủy', 'thủy thủ', 'ngọn lửa', 'mùa thu', 'mùa đông', 'hạt mưa', 'ban mai', 'ban ngày', 'cuộc đời',
      'đời sống', 'hoạt động', 'năng lượng', 'bông hoa', 'cánh hoa', 'hương thơm', 'giọng hát', 'ca hát',
      'nhảy múa', 'khán giả', 'diễn viên', 'hình ảnh', 'máy ảnh', 'nhạc sĩ', 'cô bé', 'em bé', 'trẻ em',
      'tuổi thơ', 'bài thơ', 'nhà thơ', 'bưu điện', 'ngân hàng', 'cửa hàng', 'hàng hóa', 'đường đi',
      'ngày tháng', 'bài học', 'quả bóng', 'sân bóng', 'bóng bay', 'hải đảo', 'núi rừng', 'chiến sĩ', 'bộ đội',
      'đội bóng', 'cầu thủ', 'thủ môn', 'môn học', 'học trò', 'tâm sự', 'sự thật', 'mùa màng', 'nông dân',
      'dân ca', 'ca dao', 'kéo co', 'cá vàng', 'đồng tiền', 'trung thu', 'sáng tạo', 'bài tập', 'phát minh',
      'minh họa', 'giấc ngủ', 'ngủ ngon', 'ẩm thực', 'thực phẩm', 'chất lượng', 'tử tế',
    ],
    en: [
      'apple', 'garden', 'river', 'mountain', 'ocean', 'forest', 'island', 'window', 'pencil', 'teacher',
      'student', 'school', 'market', 'coffee', 'bread', 'butter', 'cheese', 'dinner', 'breakfast', 'lunch',
      'kitchen', 'table', 'chair', 'blanket', 'pillow', 'mirror', 'camera', 'guitar', 'piano', 'music',
      'movie', 'story', 'dragon', 'castle', 'kingdom', 'planet', 'rocket', 'star', 'moon', 'sunset', 'rainbow',
      'thunder', 'winter', 'summer', 'spring', 'autumn', 'holiday', 'birthday', 'present', 'balloon', 'candle',
      'flower', 'tree', 'leaf', 'grass', 'stone', 'bridge', 'street', 'city', 'village', 'country', 'friend',
      'family', 'mother', 'father', 'sister', 'brother', 'baby', 'doctor', 'nurse', 'farmer', 'pilot', 'singer',
      'dancer', 'painter', 'writer', 'artist', 'player', 'football', 'tennis', 'swimming', 'running', 'travel',
      'airport', 'train', 'bicycle', 'motorbike', 'ticket', 'passport', 'suitcase', 'hotel', 'beach', 'sand',
      'shell', 'fish', 'turtle', 'rabbit', 'tiger', 'lion', 'monkey', 'elephant', 'giraffe', 'parrot', 'eagle',
      'spider', 'butterfly', 'honey', 'sugar', 'chocolate', 'cookie', 'noodle', 'pepper', 'tomato', 'potato',
      'carrot', 'banana', 'orange', 'lemon', 'melon', 'cherry', 'mango', 'water', 'cloud', 'storm', 'snow',
      'wind', 'fire', 'light', 'shadow', 'dream', 'secret', 'treasure', 'magic', 'puzzle', 'question',
      'answer', 'number', 'letter', 'paper', 'book', 'library', 'museum', 'hospital', 'office', 'computer',
      'phone', 'robot', 'science', 'history', 'language', 'english', 'smile', 'laugh', 'happy',
      'gentle', 'brave', 'clever', 'quiet', 'yellow', 'purple', 'silver', 'golden', 'diamond', 'crystal',
    ],
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = STARTERS;
  else root.WC_STARTERS = STARTERS;
})(typeof window !== 'undefined' ? window : globalThis);
