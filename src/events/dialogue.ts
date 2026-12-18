export interface DialogueLine {
  speaker: '티어' | '루세트' | '시스템';
  portrait?: 'tier' | 'lucete';
  text: string;
  isContract?: boolean;
}

export const OPENING_SCRIPT: DialogueLine[] = [
  {
    speaker: '시스템',
    text: '인생이 완전히 망해버린 청년 사업가 루세트. 월세조차 밀린 어느 날 밤, 허공에서 수상한 요정이 나타났다.',
  },
  {
    speaker: '티어',
    portrait: 'tier',
    text: '안녕~ 불쌍한 인간! 나는 요정캐피탈의 영업사원 티어라고 해! 네가 부모님 고생하시는 것 때문에 밤마다 운다면서?',
  },
  {
    speaker: '루세트',
    portrait: 'lucete',
    text: '누, 누구세요?! 당장 나가지 않으면 경찰에 신고할 겁니다… 아니, 신고할 전화비도 없네….',
  },
  {
    speaker: '티어',
    portrait: 'tier',
    text: '후후, 걱정 마! 요정캐피탈의 특별 상품 《인생역전! 청년사업가》를 소개해 줄게. 무려 100억 원을 바로 대출해 준단다!',
  },
  {
    speaker: '루세트',
    portrait: 'lucete',
    text: '배, 100억 원이요?! 정말인가요? 그 돈이면 부모님께 집도 사드리고…!',
  },
  {
    speaker: '티어',
    portrait: 'tier',
    text: '잠깐! 이건 법인 자금이라 개인 생활비로 빼 쓰면 횡령으로 바로 철컹철컹이야~ 그리고 조건이 딱 하나 있어. 50년 만기일시상환, 중도상환 불가, 연 10% 복리!',
  },
  {
    speaker: '티어',
    portrait: 'tier',
    text: '50년 뒤 상환액이 약 1조 1,739억 원쯤 되려나? 뭐, 사업 잘 키우면 껌이지! 자, 외쳐봐. 행운의 주문 "캐피탈리즘 호!"를 외치고 계약서에 도장 찍자!',
    isContract: true,
  },
];
